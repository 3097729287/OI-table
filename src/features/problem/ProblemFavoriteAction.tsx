import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../../i18n";
import { Icon } from "../../shared/Icon";
import {
  collectionName, getPersonalMemberships, getPersonalRevision, setPersonalMembership, usePersonalCollections, usePersonalRevision,
} from "../../shared/personalCollections";
import { StatusMessage } from "../../shared/StatusMessage";
import { Popover } from "../../shared/ui/Popover";
import { ScrollArea } from "../../shared/ui/ScrollArea";
import { CollectionNameEditor } from "../personal/CollectionNameEditor";
import "./problem-collections.css";

export function ProblemFavoriteAction({ problemId }: { problemId: string }) {
  const revision = usePersonalRevision();
  const writing = useRef(false);
  const [favoriteIds, setFavoriteIds] = useState<string[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void getPersonalMemberships(problemId).then(
      ({ favoriteIds }) => {
        if (!active || revision !== getPersonalRevision()) return;
        setFavoriteIds(favoriteIds);
        setLoadFailed(false);
      },
      () => {
        if (active && revision === getPersonalRevision()) setLoadFailed(true);
      },
    );
    return () => { active = false; };
  }, [problemId, revision, attempt]);

  async function setIncluded(id: string, included: boolean) {
    if (writing.current) return;
    writing.current = true;
    setPending(true);
    setSaveFailed(false);
    try {
      await setPersonalMembership(id, problemId, included);
      setFavoriteIds((current) => current && (included ? [...new Set([...current, id])] : current.filter((value) => value !== id)));
    } catch {
      setSaveFailed(true);
    } finally {
      writing.current = false;
      setPending(false);
    }
  }

  const assigned = Boolean(favoriteIds?.length);
  return (
    <Popover label={t("personalProblemFavorite")} className="problem-collections-popover"
      trigger={<Icon name={assigned ? "favoriteFilled" : "favorites"} />}
      triggerProps={{
        className: "ui-icon-button problem-collection-action",
        title: t("personalProblemFavorite"),
        "aria-description": assigned ? t("personalProblemFavorited") : undefined,
        "data-assigned": assigned || undefined,
      }}>
      {(popoverId) => <FavoriteGroups popoverId={popoverId} favoriteIds={favoriteIds} loadFailed={loadFailed}
          pending={pending} saveFailed={saveFailed} onChange={setIncluded}
          retry={() => { setLoadFailed(false); setAttempt((count) => count + 1); }} />}
    </Popover>
  );
}

function FavoriteGroups({ popoverId, favoriteIds, loadFailed, pending, saveFailed, retry, onChange }: {
  popoverId: string;
  favoriteIds?: string[];
  loadFailed: boolean;
  pending: boolean;
  saveFailed: boolean;
  retry(): void;
  onChange(id: string, included: boolean): void;
}) {
  const createButton = useRef<HTMLButtonElement>(null);
  const restoreCreateFocus = useRef(false);
  const [creating, setCreating] = useState(false);
  const { collections, failed, retry: retryCollections } = usePersonalCollections();

  useLayoutEffect(() => {
    if (!creating && restoreCreateFocus.current) {
      restoreCreateFocus.current = false;
      createButton.current?.focus({ preventScroll: true });
    }
  }, [creating]);

  return (
    <>
      <header className="problem-collections-popover__header">
        <h2>{t("personalProblemFavorite")}</h2>
        <button type="button" className="ui-icon-button" aria-label={t("close")} title={t("close")}
          popoverTarget={popoverId} popoverTargetAction="hide"><Icon name="close" size={14} /></button>
      </header>
      <ScrollArea className="problem-collections-popover__body" orientation="vertical">
        {failed || loadFailed ? (
          <div className="problem-collections-popover__error">
            <StatusMessage state="error">{t("personalCollectionLoadFailed")}</StatusMessage>
            <button type="button" className="ui-field" onClick={() => { if (failed) retryCollections(); if (loadFailed) retry(); }}>
              {t("retry")}
            </button>
          </div>
        ) : !collections || !favoriteIds ? <StatusMessage state="loading">{t("libraryNavigationLoading")}</StatusMessage>
          : collections.length === 0 && !creating ? <StatusMessage state="empty">{t("personalCollectionEmpty")}</StatusMessage>
          : (
            <ul className="problem-collections-popover__items" aria-busy={pending || undefined}>
              {creating && <FavoriteListRow>
                <CollectionNameEditor onFinish={(restoreFocus) => {
                  restoreCreateFocus.current = restoreFocus;
                  setCreating(false);
                }} />
              </FavoriteListRow>}
              {collections.map((item) => (
                <FavoriteListRow key={item.id} membership={{ checked: favoriteIds.includes(item.id), pending,
                  onChange: (included) => onChange(item.id, included) }}>
                  {collectionName(item)}
                </FavoriteListRow>
              ))}
            </ul>
          )}
      </ScrollArea>
      {saveFailed && <StatusMessage state="error">{t("personalMembershipSaveFailed")}</StatusMessage>}
      <footer className="problem-collections-popover__footer">
        <button ref={createButton} type="button" className="problem-collections-popover__create"
          disabled={!collections || !favoriteIds || failed || loadFailed || pending || creating}
          onClick={() => setCreating(true)}><Icon name="plus" size={14} />{t("personalCreateFavorite")}</button>
      </footer>
    </>
  );
}

function FavoriteListRow({ membership, children }: {
  membership?: { checked: boolean; pending: boolean; onChange(included: boolean): void };
  children: ReactNode;
}) {
  const Row = membership ? "label" : "div";
  return (
    <li>
      <Row className="problem-collections-popover__item">
        <span className="problem-collections-popover__checkbox">
          {membership && <input type="checkbox" checked={membership.checked} aria-disabled={membership.pending || undefined}
            onChange={(event) => membership.onChange(event.target.checked)} />}
          <span className="problem-collections-popover__checkmark" aria-hidden="true"><Icon name="check" size={14} /></span>
        </span>
        <span className="problem-collections-popover__label">{children}</span>
      </Row>
    </li>
  );
}
