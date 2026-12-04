import hashlib
import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from library_server import store
from library_server.app import create_app
from library_server.auth import COOKIE_NAME
from library_server.config import Settings

URL = "/api/libraries"
ADMIN_URL = "/api/admin/libraries"
AUTH = {"Authorization": "Bearer test-token"}
EXAMPLES = Path(__file__).resolve().parents[2] / "examples" / "problem-libraries"


def package(library_id, version=1, dependencies=(), *, kind="problem-library", extra_path=None, **fields):
    stream = io.BytesIO()
    manifest = {
        "formatVersion": 1, "kind": kind, "libraryId": library_id,
        "releaseVersion": version, "name": {"en": library_id},
    }
    if kind == "problem-library":
        manifest["problems"] = []
    manifest.update(fields)
    if dependencies:
        manifest["dependencies"] = [
            {"libraryId": dependency, "minReleaseVersion": minimum}
            for dependency, minimum in dependencies
        ]
    with zipfile.ZipFile(stream, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("library/manifest.json", json.dumps(manifest))
        if extra_path is not None:
            archive.writestr(extra_path, "unexpected")
    return stream.getvalue()


def example_package(name):
    stream = io.BytesIO()
    root = EXAMPLES / name
    with zipfile.ZipFile(stream, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted((root / "library").rglob("*")):
            if path.is_file():
                archive.write(path, path.relative_to(root).as_posix())
    return stream.getvalue()


def bundle(*packages):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for index, package_data in enumerate(packages):
            with zipfile.ZipFile(io.BytesIO(package_data)) as source:
                for entry in source.namelist():
                    archive.writestr(f"folder/{index}/{entry}", source.read(entry))
    return stream.getvalue()


def upload(client, data):
    return client.post(URL, content=data, headers={**AUTH, "Content-Type": "application/zip"})


def archive_package(library_id, version=1, nodes=(), **fields):
    return package(library_id, version, kind="archive-library",
                   archives=[{"id": node, "name": {"en": node}} for node in nodes], **fields)


def tag_node(node_id, **fields):
    return {"id": node_id, "name": {"en": node_id}, **fields}


class LibraryApiTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)

    def client(self):
        return TestClient(create_app(Settings(admin_token="test-token", data_dir=self.root)))

    def test_namespaced_example_zips_resolve_mounts_and_download_after_restart(self):
        shenyang = example_package("icpc-2026-shenyang")
        endpoint = f"{URL}/haloneko~icpc-2026-shenyang"
        with self.client() as client:
            result = upload(client, shenyang)
            self.assertEqual(result.status_code, 201, result.text)
            self.assertEqual(result.json()["library"]["authorId"], "haloneko")
            self.assertEqual(result.json()["library"]["authorName"]["zhCN"], "haloneko")
            self.assertEqual(result.json()["library"]["releaseVersion"], 1)
            self.assertEqual(len(result.json()["installPlan"]["missingPrerequisites"]), 2)
            waiting_details = client.get(f"{ADMIN_URL}/haloneko~icpc-2026-shenyang", headers=AUTH).json()
            self.assertIsNone(waiting_details["taxonomy"]["mountedArchives"][0]["name"])
            self.assertIsNone(waiting_details["taxonomy"]["mountedTags"][0]["name"])
            invalid = upload(client, archive_package("haloneko/contest-archives"))
            self.assertEqual(invalid.json()["code"], "invalid_mount")
            for name, kind, count in (
                ("contest-archives", "archive-library", 0),
                ("algorithm-tags", "tag-library", 0),
                ("example-library", "problem-library", 2),
            ):
                result = upload(client, example_package(name))
                self.assertEqual(result.status_code, 201, result.text)
                library = result.json()["library"]
                self.assertEqual((library["kind"], library["problemCount"]), (kind, count))

        with self.client() as client:
            plan = client.get(f"{endpoint}/plan").json()
            self.assertTrue(plan["ready"])
            self.assertEqual([item["libraryId"] for item in plan["installationOrder"]], [
                "haloneko/algorithm-tags", "haloneko/contest-archives", "haloneko/icpc-2026-shenyang",
            ])
            details = client.get(endpoint).json()
            self.assertEqual(details["problemCount"], 8)
            mounts = {node["id"]: node for node in details["taxonomy"]["mountedTags"]}
            self.assertEqual(mounts["graph-walk"]["packageId"], "haloneko/algorithm-tags")
            self.assertEqual(mounts["graph-walk"]["nodeId"], "graph-traversal")
            self.assertEqual(mounts["graph-walk"]["name"]["zhCN"], "图遍历")
            self.assertEqual(mounts["graph-walk"]["parentId"], "graph-theory")
            self.assertEqual(details["taxonomy"]["mountedArchives"][0]["parentId"], "icpc-2026")
            tag_base = client.get(f"{URL}/haloneko~algorithm-tags").json()["taxonomy"]
            tags = {tag["id"]: tag for tag in tag_base["tags"]}
            self.assertIsNone(tags["algorithm-topics"]["parentId"])
            self.assertEqual(tags["graph-theory"]["parentId"], "algorithm-topics")
            self.assertEqual(tags["graph-traversal"]["parentId"], "graph-theory")
            contest = client.get(f"{URL}/haloneko~contest-archives").json()["taxonomy"]
            child = next(node for node in contest["archives"] if node["id"] == "icpc-2026-shenyang")
            self.assertEqual(child["parentId"], "icpc-2026")
            self.assertEqual(client.get(f"{endpoint}/download").content, shenyang)

    def test_local_taxonomy_is_scoped_to_each_library(self):
        first = package("one/exercises", tags=[{"id": "topic", "name": {"en": "Graphs"}}])
        second = package("two/exercises", tags=[{"id": "topic", "name": {"en": "Geometry"}}])
        with self.client() as client:
            self.assertEqual(upload(client, bundle(first, second)).status_code, 201)
            for namespace, name in (("one", "Graphs"), ("two", "Geometry")):
                details = client.get(f"{ADMIN_URL}/{namespace}~exercises", headers=AUTH).json()
                self.assertEqual(details["taxonomy"]["tags"], [{"id": "topic", "name": {"en": name}, "parentId": None}])
                self.assertEqual(details["taxonomy"]["mountedTags"], [])
            self.assertEqual(client.get("/assets/api.js").headers["Cache-Control"], "no-cache")

    def test_admin_can_publish_any_namespace_and_reserved_nodes_survive_deletion(self):
        library_id = "oi-table/rounds"
        endpoint = f"{URL}/oi-table~rounds"
        with self.client() as client:
            self.assertEqual(upload(client, archive_package("other/rounds")).status_code, 201)
            self.assertEqual(upload(client, archive_package(library_id, nodes=("round", "round"))).json()["code"], "invalid_package")
            self.assertEqual(upload(client, archive_package(library_id, nodes=("round",))).status_code, 201)
            self.assertEqual(upload(client, archive_package("oi-table/other-rounds", nodes=("round",))).status_code, 201)
            self.assertEqual(upload(client, archive_package(library_id, version=2)).status_code, 200)
            preview = client.get(f"{endpoint}/deletion", headers=AUTH)
            result = client.delete(endpoint, headers={**AUTH, "If-Match": preview.headers["ETag"]})
            self.assertEqual(result.status_code, 200, result.text)
            self.assertFalse((self.root / "library-oi-table~rounds").exists())

        with self.client() as client:
            self.assertEqual(client.get(endpoint).status_code, 404)
            self.assertEqual(upload(client, archive_package(library_id, version=3, authorId="different")).json()["code"], "invalid_package")
            self.assertEqual(upload(client, archive_package(library_id, version=3, nodes=("round",))).json()["code"], "retired_node")
            self.assertEqual(upload(client, archive_package(library_id, version=3, nodes=("new-round",))).status_code, 201)

    def test_publishes_a_bundle_and_downloads_each_library_separately(self):
        names = ["icpc-2026-shenyang", "example-library", "algorithm-tags", "contest-archives"]
        shenyang, example, tags, contest = (example_package(name) for name in names)
        data = bundle(shenyang, example, tags, contest)
        with self.client() as client:
            saved = upload(client, tags).json()["library"]
            result = upload(client, data)
            self.assertEqual(result.status_code, 201, result.text)
            body = result.json()
            self.assertEqual([item["libraryId"] for item in body["libraries"]], [f"haloneko/{name}" for name in names])
            self.assertEqual(body["libraries"][2]["sha256"], saved["sha256"])
            plan = body["installPlan"]
            self.assertTrue(plan["ready"])
            self.assertEqual([item["libraryId"] for item in plan["installationOrder"]], [
                "haloneko/algorithm-tags", "haloneko/contest-archives",
                "haloneko/icpc-2026-shenyang", "haloneko/example-library",
            ])
            self.assertEqual(upload(client, data).status_code, 200)

        with self.client() as client:
            release = body["libraries"][0]
            downloaded = client.get(f"{URL}/haloneko~icpc-2026-shenyang/download", params={"sha256": release["sha256"]})
            self.assertEqual(downloaded.status_code, 200)
            self.assertEqual(hashlib.sha256(downloaded.content).hexdigest(), release["sha256"])
            self.assertEqual(len(downloaded.content), release["sizeBytes"])
            with zipfile.ZipFile(io.BytesIO(downloaded.content)) as archive:
                self.assertEqual(json.loads(archive.read("manifest.json"))["libraryId"], release["libraryId"])
                self.assertIn("h/statement.zh-cn.md", archive.namelist())
                self.assertEqual(sum(name.endswith("manifest.json") for name in archive.namelist()), 1)
            self.assertEqual(upload(client, shenyang).json()["library"]["sha256"], release["sha256"])

    def test_rejects_the_entire_bundle_when_a_release_is_invalid(self):
        first = package("another/new")
        second = package("oi-table/existing", version=1)
        with self.client() as client:
            self.assertEqual(upload(client, package("oi-table/existing", version=2)).status_code, 201)
            response = upload(client, bundle(first, second))
            self.assertEqual(response.json()["code"], "stale_release")
            self.assertEqual(response.json()["libraryId"], "oi-table/existing")
            self.assertEqual(upload(client, bundle(first, first)).status_code, 422)
            self.assertEqual(client.get(f"{URL}/another~new").status_code, 404)

    def test_recovers_a_committed_bundle_if_metadata_could_not_be_saved(self):
        data = bundle(package("alpha/first"), package("beta/second"))
        write_json = store.write_json

        def fail_one_metadata(destination, value):
            if destination.name == "metadata.json" and destination.parent.name == "library-beta~second":
                raise OSError("test interruption")
            return write_json(destination, value)

        def fail_publication(destination, value):
            if destination.name == ".publication.json":
                raise OSError("test write failure")
            return write_json(destination, value)

        with self.client() as client:
            with patch.object(store, "write_json", side_effect=fail_publication):
                self.assertEqual(upload(client, data).json()["code"], "publication_storage")
            self.assertEqual(client.get(URL).json()["libraries"], [])
            self.assertEqual(list(self.root.rglob("*.zip")), [])
            with patch.object(store, "write_json", side_effect=fail_one_metadata), self.assertLogs(level="ERROR"):
                self.assertEqual(upload(client, data).status_code, 201)
            self.assertTrue((self.root / ".publication.json").exists())
            self.assertEqual(len(client.get(URL).json()["libraries"]), 2)

        with self.client() as client:
            self.assertEqual([item["libraryId"] for item in client.get(URL).json()["libraries"]], ["alpha/first", "beta/second"])
            self.assertFalse((self.root / ".publication.json").exists())

    def test_rejects_redeclaring_a_mounted_archive(self):
        source = io.BytesIO(example_package("icpc-2026-shenyang"))
        stream = io.BytesIO()
        with zipfile.ZipFile(source) as original, zipfile.ZipFile(stream, "w") as updated:
            for filename in original.namelist():
                data = original.read(filename)
                if filename == "library/manifest.json":
                    manifest = json.loads(data)
                    manifest["archives"] = [{"id": "shenyang-2026", "name": {"en": "Copy"}}]
                    data = json.dumps(manifest)
                updated.writestr(filename, data)
        with self.client() as client:
            result = upload(client, stream.getvalue())
            self.assertEqual(result.status_code, 422, result.text)
            self.assertIn("shenyang-2026", result.json()["message"])

    def test_checks_parent_ids_and_fields_in_foundation_packages(self):
        root = tag_node("root", parentId=None)
        with self.client() as client:
            package_id = "example/topics"
            for fields in (
                {"tags": [tag_node("child", parentId="missing")]},
                {"tags": [tag_node("a", parentId="b"), tag_node("b", parentId="a")]},
                {"tags": [tag_node("child", pid="root"), root]},
                {"tags": [root], "archives": []},
                {"tags": [root], "problems": []},
                {},
            ):
                with self.subTest(fields=fields):
                    result = upload(client, package(package_id, kind="tag-library", **fields))
                    self.assertEqual(result.status_code, 422, result.text)
                    self.assertEqual(result.json()["code"], "invalid_package")
            result = upload(client, package(package_id, kind="tag-library", tags=[root, tag_node("child", parentId="root")]))
            self.assertEqual(result.status_code, 201, result.text)
            details = client.get(f"{URL}/example~topics").json()["taxonomy"]
            self.assertEqual([node["parentId"] for node in details["tags"]], [None, "root"])

    def test_tag_mounts_require_the_right_kind_and_protect_referenced_nodes(self):
        tag_id = "example/tags"
        root = tag_node("root")
        leaf = tag_node("topic", parentId="root")
        unused = tag_node("unused", parentId="root")
        with self.client() as client:
            archive_id = "example/archives"
            self.assertEqual(upload(client, archive_package(archive_id, nodes=("topic",))).status_code, 201)
            invalid = package("example/wrong", dependencies=((archive_id, 1),), mounts={
                "tags": {"topic": {"packageId": archive_id, "nodeId": "topic"}},
            })
            self.assertEqual(upload(client, invalid).json()["code"], "invalid_mount")

            consumer = package("example/exercises", dependencies=((tag_id, 1),), mounts={
                "tags": {"topic": {"packageId": tag_id, "nodeId": "topic"}},
            }, problems=[{"tags": ["topic"]}])
            base = package(tag_id, kind="tag-library", tags=[root, leaf, unused])
            self.assertEqual(upload(client, bundle(consumer, base)).status_code, 201)
            invalid_update = package(tag_id, version=2, kind="tag-library", tags=[root])
            self.assertEqual(upload(client, invalid_update).json()["code"], "invalid_mount")
            self.assertEqual(client.get(f"{URL}/example~tags").json()["releaseVersion"], 1)
            update = package(tag_id, version=2, kind="tag-library", tags=[root, leaf])
            self.assertEqual(upload(client, update).status_code, 200)

        with self.client() as client:
            reused = package(tag_id, version=3, kind="tag-library", tags=[root, leaf, unused])
            self.assertEqual(upload(client, reused).json()["code"], "retired_node")
            mounted = client.get(f"{URL}/example~exercises").json()["taxonomy"]["mountedTags"]
            self.assertEqual(mounted[0]["name"], leaf["name"])
            self.assertEqual(mounted[0]["parentId"], "root")

    def test_topological_plan_with_shared_dependency_and_delayed_publication(self):
        top = package("oi-table/top", dependencies=(("oi-table/left", 1), ("oi-table/right", 1)))
        with self.client() as client:
            result = upload(client, top)
            self.assertEqual(result.status_code, 201, result.text)
            admin_top = client.get(f"{ADMIN_URL}/oi-table~top", headers=AUTH).json()
            self.assertEqual(admin_top["name"], result.json()["library"]["name"])
            self.assertTrue(admin_top["enabled"])
            self.assertFalse(admin_top["available"])
            self.assertEqual(client.get(URL).json()["libraries"], [])
            self.assertEqual(client.get(f"{URL}/oi-table~top").status_code, 404)
            self.assertEqual(client.get(f"{URL}/oi-table~top/download").status_code, 404)
            missing = result.json()["installPlan"]
            self.assertFalse(missing["ready"])
            self.assertEqual(missing["installationOrder"], [])
            self.assertEqual([item["libraryId"] for item in missing["missingPrerequisites"]], ["oi-table/left", "oi-table/right"])
            self.assertEqual(upload(client, package("oi-table/left", dependencies=(("oi-table/base", 2),))).status_code, 201)
            self.assertEqual(upload(client, package("oi-table/right", dependencies=(("oi-table/base", 1),))).status_code, 201)
            self.assertEqual(upload(client, package("oi-table/base")).status_code, 201)
            self.assertEqual(client.get(f"{URL}/oi-table~top/plan").status_code, 404)
            plan = client.get(f"{ADMIN_URL}/oi-table~top/plan", headers=AUTH).json()
            self.assertEqual(plan["missingPrerequisites"], [{
                "requiredBy": "oi-table/left", "libraryId": "oi-table/base", "minReleaseVersion": 2,
                "availableReleaseVersion": 1, "reason": "outdated",
            }])
            self.assertEqual(upload(client, package("oi-table/base", version=2)).status_code, 200)
            plan = client.get(f"{URL}/oi-table~top/plan").json()
            self.assertTrue(plan["ready"])
            self.assertEqual([item["libraryId"] for item in plan["installationOrder"]], ["oi-table/base", "oi-table/left", "oi-table/right", "oi-table/top"])
            digest = plan["installationOrder"][-1]["sha256"]
            reply = client.get(f"{URL}/oi-table~top/download", params={"sha256": digest})
            self.assertEqual(reply.content, top)
            self.assertEqual(reply.headers["Content-Type"], "application/zip")

    def test_updates_restore_from_disk_and_deletion_removes_files(self):
        first = package("oi-table/base")
        second = package("oi-table/base", version=2)
        with self.client() as client:
            uploaded = upload(client, first).json()["library"]
            preview = client.get(f"{URL}/oi-table~base/deletion", headers=AUTH)
            self.assertEqual(upload(client, first).status_code, 200)
            self.assertEqual(upload(client, second).status_code, 200)
            self.assertEqual(upload(client, first).json()["code"], "stale_release")
            self.assertEqual(client.get(f"{URL}/oi-table~base/download", params={"sha256": uploaded["sha256"]}).status_code, 409)
            self.assertEqual(client.delete(f"{URL}/oi-table~base", headers={**AUTH, "If-Match": preview.headers["ETag"]}).status_code, 412)
            self.assertEqual(len(list((self.root / "library-oi-table~base").glob("*.zip"))), 1)
            self.assertEqual(upload(client, package("oi-table/mid", dependencies=(("oi-table/base", 2),))).status_code, 201)
            self.assertEqual(upload(client, package("oi-table/top", dependencies=(("oi-table/mid", 1),))).status_code, 201)

        with self.client() as client:
            self.assertEqual(client.get(URL).json()["libraries"][0]["releaseVersion"], 2)
            self.assertTrue(client.get(f"{URL}/oi-table~top/plan").json()["ready"])
            self.assertEqual(client.get(f"{URL}/oi-table~base/download").content, second)
            preview = client.get(f"{URL}/oi-table~base/deletion", headers=AUTH)
            self.assertEqual(preview.json()["affectedLibraries"], ["oi-table/mid", "oi-table/top"])
            self.assertEqual(client.delete(f"{URL}/oi-table~base", headers=AUTH).status_code, 428)
            self.assertEqual(client.delete(f"{URL}/oi-table~base", headers={**AUTH, "If-Match": preview.headers["ETag"]}).status_code, 200)
            self.assertFalse((self.root / "library-oi-table~base").exists())
            self.assertEqual(list(self.root.glob(".deleted-*")), [])

        with self.client() as client:
            self.assertEqual(client.get(f"{URL}/oi-table~base").status_code, 404)
            self.assertEqual(client.get(f"{URL}/oi-table~top/plan").status_code, 404)
            self.assertFalse(client.get(f"{ADMIN_URL}/oi-table~top/plan", headers=AUTH).json()["ready"])

    def test_pause_hides_dependents_and_survives_updates_and_restart(self):
        base_id = "mixed/base"
        mid_id = "mixed/mid"
        top_id = "mixed/top"
        standalone_id = "unrelated/standalone"
        base_admin = f"{ADMIN_URL}/mixed~base"
        with self.client() as client:
            batch = bundle(package(base_id), package(mid_id, dependencies=((base_id, 1),)),
                           package(top_id, dependencies=((mid_id, 1),)), package(standalone_id))
            self.assertEqual(upload(client, batch).status_code, 201)
            previous = client.get(f"{URL}/mixed~base").json()
            self.assertNotIn("enabled", previous)
            self.assertNotIn("available", previous)
            self.assertEqual(client.get(ADMIN_URL).status_code, 401)
            self.assertEqual(client.get(base_admin).status_code, 401)
            self.assertEqual(client.get(f"{base_admin}/plan").status_code, 401)
            self.assertEqual(client.patch(f"{base_admin}/availability", json={"enabled": False}).status_code, 401)
            self.assertEqual(client.patch(f"{base_admin}/availability", headers=AUTH, json={"enabled": "false"}).status_code, 422)

            response = client.patch(f"{base_admin}/availability", headers=AUTH, json={"enabled": False})
            self.assertEqual(response.status_code, 200)
            self.assertFalse(response.json()["enabled"])
            self.assertEqual(response.json()["sha256"], previous["sha256"])
            self.assertEqual([item["libraryId"] for item in client.get(URL).json()["libraries"]], [standalone_id])
            for library_id in (base_id, mid_id, top_id):
                endpoint = f"{URL}/{library_id.replace('/', '~')}"
                for suffix in ("", "/plan", "/download"):
                    hidden = client.get(endpoint + suffix, headers=AUTH)
                    self.assertEqual(hidden.status_code, 404)
                    self.assertEqual(hidden.headers["Cache-Control"], "no-store")

            admin = {item["libraryId"]: item for item in client.get(ADMIN_URL, headers=AUTH).json()["libraries"]}
            self.assertFalse(admin[base_id]["enabled"])
            self.assertTrue(admin[top_id]["enabled"])
            self.assertFalse(admin[top_id]["available"])
            plan = client.get(f"{ADMIN_URL}/mixed~top/plan", headers=AUTH).json()
            self.assertFalse(plan["ready"])
            self.assertEqual(plan["missingPrerequisites"][0]["reason"], "paused")
            self.assertEqual(plan["missingPrerequisites"][0]["libraryId"], base_id)

            updated = upload(client, package(base_id, version=2)).json()["library"]
            self.assertEqual(updated["releaseVersion"], 2)
            self.assertFalse(updated["enabled"])

        with self.client() as client:
            self.assertFalse(client.get(base_admin, headers=AUTH).json()["enabled"])
            self.assertEqual(client.get(f"{URL}/mixed~top/download").status_code, 404)
            resumed = client.patch(f"{base_admin}/availability", headers=AUTH, json={"enabled": True})
            self.assertTrue(resumed.json()["available"])
            self.assertEqual(len(client.get(URL).json()["libraries"]), 4)
            self.assertTrue(client.get(f"{URL}/mixed~top/plan").json()["ready"])
            self.assertEqual(client.get(f"{URL}/mixed~top/download").status_code, 200)

    def test_cycle_bad_upload_and_same_version_conflict_do_not_change_catalog(self):
        with self.client() as client:
            self.assertEqual(client.post(URL, content=package("oi-table/a")).status_code, 401)
            self.assertEqual(upload(client, b"not a zip").status_code, 422)
            self.assertEqual(upload(client, package("oi-table/a", extra_path="../file")).status_code, 422)
            self.assertEqual(upload(client, package("oi-table/a", complete=False)).status_code, 422)
            self.assertEqual(upload(client, package("oi-table/a", formatVersion=2)).status_code, 422)
            self.assertEqual(upload(client, package("oi-table/a", dependencies=(("b", 1),))).status_code, 422)
            original = package("oi-table/a", dependencies=(("oi-table/b", 1),))
            self.assertEqual(upload(client, original).status_code, 201)
            self.assertEqual(upload(client, package("oi-table/a")).json()["code"], "release_conflict")
            cycle = upload(client, package("oi-table/b", dependencies=(("oi-table/a", 1),)))
            self.assertEqual(cycle.status_code, 409)
            self.assertEqual(cycle.json()["cycle"], ["oi-table/b", "oi-table/a", "oi-table/b"])
            self.assertEqual(client.get(f"{ADMIN_URL}/oi-table~b", headers=AUTH).status_code, 404)
            self.assertEqual(client.get(f"{URL}/oi-table~a/download").status_code, 404)
            self.assertEqual(upload(client, package("oi-table/b")).status_code, 201)
            self.assertEqual(client.get(f"{URL}/oi-table~a/download").content, original)

    def test_administrator_login_cookie_and_logout(self):
        session = "/api/admin/session"
        with self.client() as client:
            guest = client.get("/", follow_redirects=False)
            self.assertEqual(guest.status_code, 303)
            self.assertEqual(guest.headers["Location"], "/login")
            self.assertEqual(client.get("/login").status_code, 200)
            self.assertEqual(client.get(URL).status_code, 200)
            self.assertEqual(client.post(session).status_code, 401)
            foreign = {"Origin": "https://example.invalid"}
            self.assertEqual(client.post(session, headers={**AUTH, **foreign}).status_code, 403)

            login = client.post(session, headers=AUTH)
            self.assertEqual(login.status_code, 204)
            self.assertIn("HttpOnly", login.headers["Set-Cookie"])
            self.assertIn("SameSite=strict", login.headers["Set-Cookie"])
            issued = client.cookies.get(COOKIE_NAME)
            self.assertNotEqual(issued, "test-token")
            self.assertEqual(client.get("/", follow_redirects=False).status_code, 200)
            zip_body = package("oi-table/example")
            headers = {"Content-Type": "application/zip"}
            self.assertEqual(client.post(URL, headers={**headers, **foreign}, content=zip_body).status_code, 403)
            self.assertEqual(client.post(URL, headers=headers, content=zip_body).status_code, 201)
            self.assertEqual(client.get(ADMIN_URL).status_code, 200)
            self.assertEqual(client.get(f"{URL}/oi-table~example/deletion").status_code, 200)

            self.assertEqual(client.delete(session, headers=foreign).status_code, 403)
            self.assertEqual(client.delete(session).status_code, 204)
            client.cookies.set(COOKIE_NAME, issued)
            self.assertEqual(client.get("/", follow_redirects=False).status_code, 303)
            self.assertEqual(client.post(URL, headers=headers, content=zip_body).status_code, 401)
            self.assertEqual(upload(client, zip_body).status_code, 200)
