import { useEffect, useMemo, useState } from "react";
import { Link2, Loader2, Search, X } from "lucide-react";
import { Modal } from "../ui/modal";
import type { SketchFile } from "../../simulation/microcontrollers/arduino/sketch";
import { COMMON_ARDUINO_LIBRARIES, ESP32_ARDUINO_LIBRARY_NAMES, ESP32_ONLY_ARDUINO_LIBRARIES } from "../../simulation/microcontrollers/arduino/libraries";
import {
  isLibraryPreinstalled,
  isValidLibraryName,
  validateLibraryInstallUrl,
  type LibrarySearchCandidate,
} from "../../simulation/microcontrollers/arduino/missingLibraries";
import { useArduinoStore } from "../../store/useArduinoStore";

interface LibraryPickerProps {
  partId: string;
  boardId?: string;
  libraries: string[];
  activeFile: SketchFile;
  onClose: () => void;
}

export function LibraryPicker({ partId, boardId, libraries, activeFile, onClose }: LibraryPickerProps) {
  const updateFileContent = useArduinoStore((s) => s.updateFileContent);
  const addSketchLibrary = useArduinoStore((s) => s.addSketchLibrary);
  const [librarySearch, setLibrarySearch] = useState("");
  const [onlineResults, setOnlineResults] = useState<LibrarySearchCandidate[]>([]);
  const [searchingOnline, setSearchingOnline] = useState(false);
  const [installingName, setInstallingName] = useState<string | null>(null);
  const [customMode, setCustomMode] = useState<"name" | "url">("name");
  const [newLibraryName, setNewLibraryName] = useState("");
  const [newLibraryUrl, setNewLibraryUrl] = useState("");
  const [newLibraryError, setNewLibraryError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const canInstall = process.env.NODE_ENV === "development";
  const query = librarySearch.trim().toLowerCase();
  const availableLibraries = useMemo(
    () =>
      boardId === "esp32-devkit-v1"
        ? [...COMMON_ARDUINO_LIBRARIES, ...ESP32_ONLY_ARDUINO_LIBRARIES]
        : COMMON_ARDUINO_LIBRARIES,
    [boardId]
  );
  const filteredLibraries = availableLibraries.filter((library) =>
    (canInstall || isLibraryPreinstalled(library.name, boardId)) &&
    (boardId !== "esp32-devkit-v1" || ESP32_ARDUINO_LIBRARY_NAMES.has(library.name.toLowerCase())) &&
    `${library.name} ${library.include} ${library.description}`.toLowerCase().includes(query)
  );

  // Debounced search against the Arduino Library Manager index for any library not in the local catalog.
  useEffect(() => {
    const raw = librarySearch.trim();
    if (raw.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: raw });
        if (boardId) params.set("boardId", boardId);
        const res = await fetch(`/api/mcu/libraries/search?${params.toString()}`);
        if (!res.ok) {
          if (!cancelled) setOnlineResults([]);
          return;
        }
        const data = (await res.json()) as { results?: LibrarySearchCandidate[] };
        if (cancelled) return;
        const catalogNames = new Set(availableLibraries.map((lib) => lib.name.toLowerCase()));
        setOnlineResults(
          (data.results ?? []).filter((item) => !catalogNames.has(item.name.toLowerCase()))
        );
      } catch {
        if (!cancelled) setOnlineResults([]);
      } finally {
        if (!cancelled) setSearchingOnline(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [librarySearch, boardId, availableLibraries]);

  function includeDirective(include: string) {
    const directive = `#include <${include}>`;
    if (!activeFile.content.includes(directive)) {
      updateFileContent(partId, activeFile.name, `${directive}\n${activeFile.content}`);
    }
  }

  async function installLibrary(payload: { name?: string; url?: string }, include?: string) {
    const busyKey = payload.url ?? payload.name ?? "custom";
    setInstallingName(busyKey);
    setNewLibraryError(null);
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
        setNewLibraryError(data.error ?? "Could not install library.");
        return;
      }
      const installedName = data.libraryName ?? payload.name;
      if (installedName) {
        addSketchLibrary(partId, installedName);
      }
      if (include) includeDirective(include);
      setStatusMessage(data.message ?? `Installed ${installedName}.`);
      setNewLibraryName("");
      setNewLibraryUrl("");
    } catch {
      setNewLibraryError("Network error while installing library.");
    } finally {
      setInstallingName(null);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      className="cb-arduino-library-dialog"
      backdropClassName="cb-arduino-library-backdrop"
      labelledBy="cb-arduino-library-title"
    >
      <header className="cb-arduino-library-heading">
        <div>
          <h2 id="cb-arduino-library-title">Arduino libraries</h2>
          <p>{canInstall ? "Include a built-in library, search the Arduino index, or install from a URL." : "Include a library available in the compiler."}</p>
        </div>
        <button type="button" className="cb-arduino-library-dismiss" aria-label="Close library picker" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <label className="cb-arduino-library-search">
        <Search size={15} />
        <input
          data-initial-focus
          aria-label="Search libraries"
          type="search"
          value={librarySearch}
          placeholder="Search libraries or headers (e.g. Adafruit_SSD1306.h)…"
          onChange={(e) => {
            const next = e.target.value;
            setLibrarySearch(next);
            if (next.trim().length < 2) {
              setOnlineResults([]);
              setSearchingOnline(false);
            } else {
              setSearchingOnline(true);
            }
          }}
        />
        {searchingOnline && <Loader2 size={14} className="cb-spin" aria-label="Searching online index" />}
      </label>
      <div className="cb-arduino-library-list">
        {filteredLibraries.map((library) => {
          const included = libraries.some((name) => name.toLowerCase() === library.name.toLowerCase());
          return (
            <article className="cb-arduino-library-row" key={library.name}>
              <button
                type="button"
                className={`cb-arduino-library-include ${included ? "included" : ""}`}
                aria-label={included ? library.name + " included" : "Include " + library.name}
                disabled={included || installingName !== null}
                onClick={() => {
                  if (!addSketchLibrary(partId, library.name)) {
                    setNewLibraryError("Could not include this library. A sketch supports up to 10 libraries.");
                    return;
                  }
                  setNewLibraryError(null);
                  includeDirective(library.include);
                }}
              >
                {included ? "Included" : "Include"}
              </button>
              <strong>{library.name}</strong>
              <span>{library.description}</span>
            </article>
          );
        })}

        {onlineResults.map((library) => {
          const included = libraries.some((name) => name.toLowerCase() === library.name.toLowerCase());
          const isBusy = installingName === library.name;
          return (
            <article className="cb-arduino-library-row" key={`idx:${library.name}`}>
              <button
                type="button"
                className={`cb-arduino-library-include ${included ? "included" : ""}`}
                disabled={included || installingName !== null}
                onClick={() => void installLibrary({ name: library.name }, library.include)}
              >
                {included ? "Included" : isBusy ? "Installing…" : "Install"}
              </button>
              <strong>
                {library.name}
                {library.version ? ` v${library.version}` : ""}
              </strong>
              <span>{library.description}</span>
            </article>
          );
        })}

        {filteredLibraries.length === 0 && onlineResults.length === 0 && !searchingOnline && (
          <p className="cb-arduino-library-empty">
            {canInstall ? "No matching libraries found. Try installing by exact name or URL below." : "No matching preinstalled libraries found."}
          </p>
        )}
      </div>

      {canInstall && <form
        className="cb-arduino-library-custom"
        onSubmit={(e) => {
          e.preventDefault();
          if (customMode === "url") {
            const checked = validateLibraryInstallUrl(newLibraryUrl);
            if (!checked.ok) {
              setNewLibraryError(checked.error);
              return;
            }
            void installLibrary({ url: checked.url, name: checked.suggestedName });
            return;
          }
          if (!isValidLibraryName(newLibraryName)) {
            setNewLibraryError("Enter a valid Arduino Library Manager name.");
            return;
          }
          void installLibrary({ name: newLibraryName.trim() });
        }}
      >
        <div className="cb-arduino-library-mode-row">
          <label htmlFor="cb-arduino-custom-library">
            {customMode === "url" ? "Install library from URL (.zip or GitHub)" : "Install library by name"}
          </label>
          <button
            type="button"
            className="cb-arduino-library-mode-toggle"
            onClick={() => {
              setCustomMode((m) => (m === "name" ? "url" : "name"));
              setNewLibraryError(null);
            }}
          >
            <Link2 size={12} />
            <span>{customMode === "name" ? "Use URL" : "Use name"}</span>
          </button>
        </div>
        <div>
          {customMode === "url" ? (
            <input
              id="cb-arduino-custom-library"
              type="url"
              value={newLibraryUrl}
              placeholder="https://github.com/owner/repo or https://.../library.zip"
              disabled={installingName !== null}
              onChange={(e) => {
                setNewLibraryUrl(e.target.value);
                setNewLibraryError(null);
              }}
            />
          ) : (
            <input
              id="cb-arduino-custom-library"
              value={newLibraryName}
              placeholder="Library name (e.g. Adafruit SSD1306)"
              disabled={installingName !== null}
              onChange={(e) => {
                setNewLibraryName(e.target.value);
                setNewLibraryError(null);
              }}
            />
          )}
          <button type="submit" disabled={installingName !== null}>
            {installingName !== null ? "Installing…" : "Install"}
          </button>
        </div>
        {statusMessage && <span className="cb-diag-missing-ok">{statusMessage}</span>}
        {newLibraryError && <span role="alert" className="cb-arduino-add-file-err">{newLibraryError}</span>}
      </form>}
    </Modal>
  );
}
