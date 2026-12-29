import { useEffect, useState } from "react";
import { Link2, Loader2, X } from "lucide-react";
import { Modal } from "../ui/modal";
import {
  matchCatalogLibraries,
  validateLibraryInstallUrl,
  type LibrarySearchCandidate,
} from "../../simulation/microcontrollers/arduino/missingLibraries";
import { useArduinoStore } from "../../store/useArduinoStore";

interface MissingLibraryRecoveryProps {
  partId: string;
  boardId?: string;
  missingHeaders: string[];
  onClose: () => void;
}

interface HeaderSearchState {
  loading: boolean;
  candidates: LibrarySearchCandidate[];
  error?: string;
}

export function MissingLibraryRecovery({
  partId,
  boardId,
  missingHeaders,
  onClose,
}: MissingLibraryRecoveryProps) {
  const addSketchLibrary = useArduinoStore((s) => s.addSketchLibrary);
  const compileSketch = useArduinoStore((s) => s.compileSketch);

  const [searches, setSearches] = useState<Record<string, HeaderSearchState>>({});
  const [installingKey, setInstallingKey] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [showUrlForm, setShowUrlForm] = useState(false);
  const [libraryUrl, setLibraryUrl] = useState("");

  useEffect(() => {
    if (missingHeaders.length === 0) return;
    let cancelled = false;

    const initial: Record<string, HeaderSearchState> = {};
    for (const header of missingHeaders) {
      initial[header] = {
        loading: true,
        candidates: matchCatalogLibraries(header, boardId),
      };
    }
    setSearches(initial);
    setInstallError(null);
    setStatusMessage(null);
    setShowUrlForm(false);

    void Promise.all(
      missingHeaders.map(async (header) => {
        try {
          const params = new URLSearchParams({ q: header });
          if (boardId) params.set("boardId", boardId);
          const res = await fetch(`/api/mcu/libraries/search?${params.toString()}`);
          if (!res.ok) throw new Error("Library search unavailable");
          const data = (await res.json()) as { results?: LibrarySearchCandidate[] };
          if (cancelled) return;
          setSearches((prev) => ({
            ...prev,
            [header]: {
              loading: false,
              candidates: Array.isArray(data.results) && data.results.length > 0
                ? data.results
                : matchCatalogLibraries(header, boardId),
            },
          }));
        } catch {
          if (cancelled) return;
          setSearches((prev) => ({
            ...prev,
            [header]: {
              loading: false,
              candidates: matchCatalogLibraries(header, boardId),
              error: "Could not search the online library index.",
            },
          }));
        }
      })
    );

    return () => {
      cancelled = true;
    };
  }, [missingHeaders, boardId]);

  if (missingHeaders.length === 0) return null;

  async function installAndRecompile(payload: { name?: string; url?: string }, key: string) {
    setInstallingKey(key);
    setInstallError(null);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/mcu/libraries/install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, boardId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        libraryName?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setInstallError(data.error ?? "Could not install library.");
        return;
      }
      const installedName = data.libraryName ?? payload.name;
      if (installedName) {
        addSketchLibrary(partId, installedName);
      }
      setStatusMessage(`${data.message ?? `Installed ${installedName}.`} Recompiling…`);
      setLibraryUrl("");
      onClose();
      await compileSketch(partId);
    } catch {
      setInstallError("Network error while installing library.");
    } finally {
      setInstallingKey(null);
    }
  }

  const canInstall = process.env.NODE_ENV === "development";
  const anyNotFound = missingHeaders.some((h) => {
    const state = searches[h];
    return state && !state.loading && state.candidates.length === 0;
  });

  return (
    <Modal
      open
      onClose={() => {
        if (installingKey === null) onClose();
      }}
      className="cb-arduino-library-dialog"
      backdropClassName="cb-arduino-library-backdrop"
      labelledBy="cb-missing-lib-title"
    >
      <header className="cb-arduino-library-heading">
        <div>
          <h2 id="cb-missing-lib-title">
            Missing {missingHeaders.length === 1 ? "library" : "libraries"}
          </h2>
          <p>
            Compilation could not find <strong>{missingHeaders.join(", ")}</strong>. {canInstall ? "Choose a matching library to install and recompile." : "Only preinstalled libraries are available in this deployment."}
          </p>
        </div>
        <button
          type="button"
          className="cb-arduino-library-dismiss"
          aria-label="Close missing library dialog"
          disabled={installingKey !== null}
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </header>

      <div className="cb-arduino-library-list">
        {missingHeaders.map((header) => {
          const state = searches[header];
          const candidates = state?.candidates ?? [];
          return (
            <div key={header}>
              {state?.loading && candidates.length === 0 && (
                <p className="cb-arduino-library-empty" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                  <Loader2 size={14} className="cb-spin" />
                  <span>Searching for {header}…</span>
                </p>
              )}

              {canInstall && candidates.slice(0, 6).map((candidate) => {
                const key = `${header}:${candidate.name}`;
                const isBusy = installingKey === key;
                return (
                  <article className="cb-arduino-library-row" key={key}>
                    <button
                      type="button"
                      className="cb-arduino-library-include"
                      disabled={installingKey !== null}
                      onClick={() => void installAndRecompile({ name: candidate.name }, key)}
                    >
                      {isBusy ? "Installing…" : "Install"}
                    </button>
                    <strong>
                      {candidate.name}
                      {candidate.version ? ` v${candidate.version}` : ""}
                    </strong>
                    <span title={candidate.description}>{candidate.description}</span>
                  </article>
                );
              })}

              {canInstall && !state?.loading && candidates.length === 0 && (
                <p className="cb-arduino-library-empty">
                  No matching library found for <strong>{header}</strong>. Install it from a GitHub link or .zip URL below.
                </p>
              )}
            </div>
          );
        })}
      </div>

      {canInstall && <form
        className="cb-arduino-library-custom"
        onSubmit={(e) => {
          e.preventDefault();
          const checked = validateLibraryInstallUrl(libraryUrl);
          if (!checked.ok) {
            setInstallError(checked.error);
            return;
          }
          void installAndRecompile({ url: checked.url, name: checked.suggestedName }, "url");
        }}
      >
        <div className="cb-arduino-library-mode-row">
          <label htmlFor="cb-missing-library-url">
            {showUrlForm || anyNotFound ? "Install from URL (.zip or GitHub)" : "Don't see the right library?"}
          </label>
          {!showUrlForm && !anyNotFound && (
            <button
              type="button"
              className="cb-arduino-library-mode-toggle"
              onClick={() => setShowUrlForm(true)}
            >
              <Link2 size={12} />
              <span>Install from URL</span>
            </button>
          )}
        </div>
        {(showUrlForm || anyNotFound) && (
          <div>
            <input
              id="cb-missing-library-url"
              type="url"
              placeholder="https://github.com/owner/repo or https://.../library.zip"
              value={libraryUrl}
              disabled={installingKey !== null}
              onChange={(e) => {
                setLibraryUrl(e.target.value);
                setInstallError(null);
              }}
            />
            <button
              type="submit"
              className="cb-arduino-library-submit"
              disabled={installingKey !== null || !libraryUrl.trim()}
            >
              {installingKey === "url" ? "Installing…" : "Install"}
            </button>
          </div>
        )}
        {statusMessage && <span className="cb-diag-missing-ok">{statusMessage}</span>}
        {installError && <span role="alert" className="cb-arduino-add-file-err">{installError}</span>}
      </form>}
    </Modal>
  );
}
