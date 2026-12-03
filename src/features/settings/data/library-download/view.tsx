import { useEffect, useState } from "react";
import { locale, t } from "../../../../i18n";
import { StatusMessage } from "../../../../shared/StatusMessage";
import { FormDialog } from "../../../../shared/ui/FormDialog";
import { RetryButton } from "../../../../shared/ui/RetryButton";
import {
  downloadCloudProblemLibrary, listCloudProblemLibraries, listProblemLibraries, localizedLibraryText,
  planCloudProblemLibrary, useLibraryRevision, type CloudInstallPlan, type CloudLibrary, type ProblemLibrary,
} from "../../../../shared/problemLibrary";
import { useSettings } from "../../../../shared/settings";
import type { WorkspaceViewOptions, WorkspaceViewProps } from "../../../../workspace/views";
import { ErrorDetails, operationError } from "../library-management/feedback";
import "../library-management/library-management.css";
import "./library-download.css";

export const workspaceView = {
  id: "library-download",
  title: "libraryDownload",
  icon: "catalog",
  singleton: true,
} satisfies WorkspaceViewOptions;

function nameOf(library: CloudLibrary) {
  return localizedLibraryText(library.name, locale) || library.libraryId;
}

function downloadAction(library: CloudLibrary, local: ProblemLibrary | undefined) {
  if (!local) return "libraryDownloadInstall";
  if (local.releaseVersion > library.releaseVersion) return undefined;
  if (local.status === "uninstalled") return "libraryDownloadInstall";
  return local.releaseVersion < library.releaseVersion ? "libraryDownloadUpdate" : undefined;
}

function Failure({ error, loading }: { error: unknown; loading?: boolean }) {
  const { title, detail } = operationError(error, loading ? "libraryDownloadLoadFailed" : "libraryDownloadFailed");
  return <>
    <StatusMessage state="error">{t(title)}</StatusMessage>
    {detail && <ErrorDetails detail={detail} />}
  </>;
}

function DownloadDialog({ library, onClose, onInstalled }: {
  library: CloudLibrary;
  onClose: () => void;
  onInstalled: (count: number) => void;
}) {
  const [plan, setPlan] = useState<CloudInstallPlan>();
  const [failure, setFailure] = useState<{ error: unknown }>();
  const [attempt, setAttempt] = useState(0);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let active = true;
    void planCloudProblemLibrary(library.libraryId).then(
      (result) => { if (active) setPlan(result); },
      (error) => { if (active) setFailure({ error }); },
    );
    return () => { active = false; };
  }, [library.libraryId, attempt]);

  async function install() {
    if (downloading || !plan?.packages.length) return;
    setDownloading(true);
    setFailure(undefined);
    try {
      const installed = await downloadCloudProblemLibrary(library.libraryId, plan.packages.map((item) => item.sha256));
      onInstalled(installed.length);
    } catch (error) {
      setFailure({ error });
      setPlan(undefined);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <FormDialog title={nameOf(library)} busy={downloading}
      status={downloading ? t("libraryDownloadInstalling") : undefined}
      submitting={downloading} submitLabel={t("libraryDownloadApply")}
      submitDisabled={!plan?.packages.length} onSubmit={() => void install()} onClose={onClose}>
      {failure ? <>
        <Failure error={failure.error} />
        <RetryButton onRetry={() => { setFailure(undefined); setPlan(undefined); setAttempt((value) => value + 1); }} />
      </> : !plan ? <StatusMessage state="loading">{t("libraryDownloadChecking")}</StatusMessage> :
        plan.missingPrerequisites.length ? <>
          <StatusMessage state="error">{t("libraryDownloadMissing")}</StatusMessage>
          <ul className="library-download__requirements">
            {plan.missingPrerequisites.map((item, index) => (
              <li key={index}>{t(item.availableReleaseVersion === null ? "libraryDownloadMissingItem" : "libraryDownloadOutdatedItem", {
                name: item.libraryId, parent: item.requiredBy, version: item.minReleaseVersion,
                available: item.availableReleaseVersion ?? 0,
              })}</li>
            ))}
          </ul>
        </> : plan.packages.length ? <>
          <p>{t("libraryDownloadOrder")}</p>
          <ol className="library-download__requirements">
            {plan.packages.map((item) => <li key={item.libraryId}>{nameOf(item)} · v{item.releaseVersion}</li>)}
          </ol>
        </> : <StatusMessage state="empty">{t("libraryDownloadCurrent")}</StatusMessage>}
    </FormDialog>
  );
}

type CatalogState = {
  request: string;
} & ({ libraries: CloudLibrary[]; local: ProblemLibrary[] } | { error: unknown });

export default function LibraryDownloadView({ title, open }: WorkspaceViewProps) {
  const { settings, loadFailed } = useSettings();
  const revision = useLibraryRevision();
  const [reload, setReload] = useState(0);
  const [catalog, setCatalog] = useState<CatalogState>();
  const [selected, setSelected] = useState<CloudLibrary>();
  const [installed, setInstalled] = useState<number>();
  const address = settings?.libraryServerUrl;
  const request = JSON.stringify([address, revision, reload]);
  const current = catalog?.request === request ? catalog : undefined;
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    if (!address) return;
    let active = true;
    void Promise.all([listCloudProblemLibraries(), listProblemLibraries()]).then(
      ([libraries, local]) => { if (active) setCatalog({ request, libraries, local }); },
      (error) => { if (active) setCatalog({ request, error }); },
    );
    return () => { active = false; };
  }, [address, request]);

  const configure = () => open({ id: "settings", params: { group: "library-server" } });
  const localById = new Map(current && "local" in current ? current.local.map((library) => [library.id, library]) : []);

  return (
    <section className="workspace workbench-page library-management">
      <header className="library-management__header">
        <h1 className="library-management__heading">{title}</h1>
        {address && <button type="button" className="ui-field library-management__button"
          disabled={!current} onClick={refresh}>{t("libraryDownloadRefresh")}</button>}
      </header>
      {installed !== undefined && <p className="library-download__feedback" role="status">{t("libraryDownloadCompleted", { count: installed })}</p>}
      {!settings ? <StatusMessage state={loadFailed ? "error" : "loading"}>{t(loadFailed ? "settingsLoadFailed" : "settingsLoading")}</StatusMessage>
        : !address ? <div className="library-management__empty">
          <StatusMessage state="empty">{t("libraryDownloadNoServer")}</StatusMessage>
          <button className="ui-field library-management__button" type="button" onClick={configure}>{t("libraryServer")}</button>
        </div> : !current ? <StatusMessage state="loading">{t("libraryDownloadLoading")}</StatusMessage>
        : "error" in current ? <div className="library-management__empty">
          <Failure error={current.error} loading />
          <RetryButton onRetry={refresh} />
        </div> : current.libraries.length ? (
          <div className="library-management__section">
            <table className="library-management__table library-download__table">
              <thead><tr>
                <th scope="col">{t("libraryManagementColumnLibrary")}</th>
                <th scope="col">{t("libraryDownloadLocalVersion")}</th>
                <th scope="col">{t("libraryManagementColumnActions")}</th>
              </tr></thead>
              <tbody>{current.libraries.map((library) => {
                const local = localById.get(library.libraryId);
                const action = downloadAction(library, local);
                return <tr key={library.libraryId}>
                  <th scope="row">
                    <div className="library-management__identity" data-selectable>
                      <div className="library-management__name-line">
                        <span className="library-management__name">{nameOf(library)}</span>
                        <span className="library-management__version">v{library.releaseVersion}</span>
                      </div>
                      <span className="library-management__id">{library.libraryId}</span>
                    </div>
                  </th>
                  <td>{local && local.status !== "uninstalled" ? `v${local.releaseVersion}` : "—"}</td>
                  <td>{action ? <button type="button" className="ui-field library-management__button" data-variant="quiet"
                    aria-label={`${t(action)} ${nameOf(library)}`} onClick={() => { setInstalled(undefined); setSelected(library); }}>
                    {t(action)}
                  </button> : t(local && local.releaseVersion > library.releaseVersion
                    ? "libraryDownloadLocalNewer" : "libraryDownloadCurrent")}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>
        ) : <StatusMessage state="empty">{t("libraryDownloadEmpty")}</StatusMessage>}
      {selected && <DownloadDialog key={selected.libraryId} library={selected} onClose={() => setSelected(undefined)}
        onInstalled={(count) => { setSelected(undefined); setInstalled(count); }} />}
    </section>
  );
}
