import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient

from library_server.app import create_app
from library_server.auth import COOKIE_NAME
from library_server.config import Settings

URL = "/api/libraries"
AUTH = {"Authorization": "Bearer test-token"}
EXAMPLES = Path(__file__).resolve().parents[2] / "examples" / "problem-libraries"


def package(library_id, version=1, dependencies=(), *, extra_path=None, complete=True):
    stream = io.BytesIO()
    source = EXAMPLES / "example-basics"
    manifest = json.loads((source / "manifest.json").read_text(encoding="utf-8"))
    manifest.update(libraryId=library_id, releaseVersion=version, complete=complete)
    with zipfile.ZipFile(stream, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("library/manifest.json", json.dumps(manifest))
        for path in source.rglob("*.md"):
            archive.write(path, "library/" + path.relative_to(source).as_posix())
        if dependencies:
            cloud = {"dependencies": [
                {"libraryId": dependency, "minReleaseVersion": minimum}
                for dependency, minimum in dependencies
            ]}
            archive.writestr("cloud.json", json.dumps(cloud))
        if extra_path is not None:
            archive.writestr(extra_path, "unexpected")
    return stream.getvalue()


def upload(client, data):
    return client.post(URL, content=data, headers={**AUTH, "Content-Type": "application/zip"})


class LibraryApiTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)

    def client(self):
        return TestClient(create_app(Settings(admin_token="test-token", data_dir=self.root)))

    def test_topological_plan_with_shared_dependency_and_delayed_publication(self):
        top = package("top", dependencies=(("left", 1), ("right", 1)))
        with self.client() as client:
            result = upload(client, top)
            self.assertEqual(result.status_code, 201, result.text)
            self.assertEqual(client.get(f"{URL}/top").json()["name"], result.json()["library"]["name"])
            missing = result.json()["installPlan"]
            self.assertFalse(missing["ready"])
            self.assertEqual(missing["installationOrder"], [])
            self.assertEqual([item["libraryId"] for item in missing["missingPrerequisites"]], ["left", "right"])
            self.assertEqual(upload(client, package("left", dependencies=(("base", 2),))).status_code, 201)
            self.assertEqual(upload(client, package("right", dependencies=(("base", 1),))).status_code, 201)
            self.assertEqual(upload(client, package("base")).status_code, 201)
            plan = client.get(f"{URL}/top/plan").json()
            self.assertEqual(plan["missingPrerequisites"], [{
                "requiredBy": "left", "libraryId": "base", "minReleaseVersion": 2,
                "availableReleaseVersion": 1, "reason": "outdated",
            }])
            self.assertEqual(upload(client, package("base", version=2)).status_code, 200)
            plan = client.get(f"{URL}/top/plan").json()
            self.assertTrue(plan["ready"])
            self.assertEqual([item["libraryId"] for item in plan["installationOrder"]], ["base", "left", "right", "top"])
            digest = plan["installationOrder"][-1]["sha256"]
            reply = client.get(f"{URL}/top/download", params={"sha256": digest})
            self.assertEqual(reply.content, top)
            self.assertEqual(reply.headers["Content-Type"], "application/zip")

    def test_updates_restore_from_disk_and_deletion_removes_files(self):
        first = package("base")
        second = package("base", version=2)
        with self.client() as client:
            uploaded = upload(client, first).json()["library"]
            preview = client.get(f"{URL}/base/deletion", headers=AUTH)
            self.assertEqual(upload(client, first).status_code, 200)
            self.assertEqual(upload(client, second).status_code, 200)
            self.assertEqual(upload(client, first).json()["code"], "stale_release")
            self.assertEqual(client.get(f"{URL}/base/download", params={"sha256": uploaded["sha256"]}).status_code, 409)
            self.assertEqual(client.delete(f"{URL}/base", headers={**AUTH, "If-Match": preview.headers["ETag"]}).status_code, 412)
            self.assertEqual(len(list((self.root / "library-base").glob("*.zip"))), 1)
            self.assertEqual(upload(client, package("mid", dependencies=(("base", 2),))).status_code, 201)
            self.assertEqual(upload(client, package("top", dependencies=(("mid", 1),))).status_code, 201)

        with self.client() as client:
            self.assertEqual(client.get(URL).json()["libraries"][0]["releaseVersion"], 2)
            self.assertTrue(client.get(f"{URL}/top/plan").json()["ready"])
            self.assertEqual(client.get(f"{URL}/base/download").content, second)
            preview = client.get(f"{URL}/base/deletion", headers=AUTH)
            self.assertEqual(preview.json()["affectedLibraries"], ["mid", "top"])
            self.assertEqual(client.delete(f"{URL}/base", headers=AUTH).status_code, 428)
            self.assertEqual(client.delete(f"{URL}/base", headers={**AUTH, "If-Match": preview.headers["ETag"]}).status_code, 200)
            self.assertFalse((self.root / "library-base").exists())
            self.assertEqual(list(self.root.glob(".deleted-*")), [])

        with self.client() as client:
            self.assertEqual(client.get(f"{URL}/base").status_code, 404)
            self.assertFalse(client.get(f"{URL}/top/plan").json()["ready"])

    def test_cycle_bad_upload_and_same_version_conflict_do_not_change_catalog(self):
        with self.client() as client:
            self.assertEqual(client.post(URL, content=package("a")).status_code, 401)
            self.assertEqual(upload(client, b"not a zip").status_code, 422)
            self.assertEqual(upload(client, package("a", extra_path="../file")).status_code, 422)
            self.assertEqual(upload(client, package("a", complete=False)).status_code, 422)
            original = package("a", dependencies=(("b", 1),))
            self.assertEqual(upload(client, original).status_code, 201)
            self.assertEqual(upload(client, package("a")).json()["code"], "release_conflict")
            cycle = upload(client, package("b", dependencies=(("a", 1),)))
            self.assertEqual(cycle.status_code, 409)
            self.assertEqual(cycle.json()["cycle"], ["b", "a", "b"])
            self.assertEqual(client.get(f"{URL}/b").status_code, 404)
            self.assertEqual(client.get(f"{URL}/a/download").content, original)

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
            zip_body = package("example")
            headers = {"Content-Type": "application/zip"}
            self.assertEqual(client.post(URL, headers={**headers, **foreign}, content=zip_body).status_code, 403)
            self.assertEqual(client.post(URL, headers=headers, content=zip_body).status_code, 201)
            self.assertEqual(client.get(f"{URL}/example/deletion").status_code, 200)

            self.assertEqual(client.delete(session, headers=foreign).status_code, 403)
            self.assertEqual(client.delete(session).status_code, 204)
            client.cookies.set(COOKIE_NAME, issued)
            self.assertEqual(client.get("/", follow_redirects=False).status_code, 303)
            self.assertEqual(client.post(URL, headers=headers, content=zip_body).status_code, 401)
            self.assertEqual(upload(client, zip_body).status_code, 200)
