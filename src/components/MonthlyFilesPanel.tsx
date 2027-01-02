import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  FileArchive,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  HardDrive,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import {
  buildDailyArchiveDigest,
  buildMonthlyArchive,
  deleteVaultMonth,
  downloadMonthCsv,
  downloadMonthMarkdown,
  formatBytes,
  formatMonthLabel,
  getVaultStorageInfo,
  listAvailableMonths,
  listVaultMonths,
  MonthlyArchiveFile,
  openMonthFileFromDevice,
  parseMonthlyArchiveText,
  readVaultMonth,
  saveMonthFileToDevice,
  saveMonthToVault,
  shiftMonthKey,
  toMonthKey,
  VaultEntryMeta,
  VaultStorageInfo,
} from '../utils/monthlyArchive';
import { MAX_IMPORT_BYTES } from '../utils/privacyCrypto';
import { ConfirmDialog } from './ConfirmDialog';

export function MonthlyFilesPanel() {
  const { state, selectedDate, mergeMonthlyArchive, showToast } = useStudy();
  const [selectedMonth, setSelectedMonth] = useState<string>(() => toMonthKey(selectedDate));
  const [vaultEntries, setVaultEntries] = useState<VaultEntryMeta[]>([]);
  const [storageInfo, setStorageInfo] = useState<VaultStorageInfo | null>(null);
  const [loadingVault, setLoadingVault] = useState(true);
  const [savingVault, setSavingVault] = useState(false);

  const [previewArchive, setPreviewArchive] = useState<MonthlyArchiveFile | null>(null);
  const [previewSourceName, setPreviewSourceName] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<MonthlyArchiveFile | null>(null);
  const [confirmDeleteName, setConfirmDeleteName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshVault = useCallback(async () => {
    try {
      const [entries, info] = await Promise.all([
        listVaultMonths(),
        getVaultStorageInfo(),
      ]);
      setVaultEntries(entries);
      setStorageInfo(info);
    } finally {
      setLoadingVault(false);
    }
  }, []);

  useEffect(() => {
    void refreshVault();
  }, [refreshVault]);

  const availableMonths = useMemo(
    () => listAvailableMonths(state, selectedDate),
    [state, selectedDate]
  );

  const liveArchive = useMemo(
    () => buildMonthlyArchive(state, selectedMonth),
    [state, selectedMonth]
  );

  const previewDigest = useMemo(() => {
    if (!previewArchive) return [];
    return buildDailyArchiveDigest(previewArchive, state);
  }, [previewArchive, state]);

  const savedEntryForSelected = useMemo(
    () => vaultEntries.find((e) => e.monthKey === selectedMonth) || null,
    [vaultEntries, selectedMonth]
  );

  const handleSaveToVault = async () => {
    setSavingVault(true);
    setFileError(null);
    try {
      const meta = await saveMonthToVault(liveArchive);
      await refreshVault();
      showToast(
        `Saved ${meta.label} (${formatBytes(meta.sizeBytes)}).`,
        'success'
      );
    } catch {
      setFileError('Could not save this month to browser storage.');
    } finally {
      setSavingVault(false);
    }
  };

  const handleSaveToDevice = async (archive: MonthlyArchiveFile) => {
    setFileError(null);
    const res = await saveMonthFileToDevice(archive);
    if (res.cancelled) return;
    if (res.ok) {
      showToast(
        res.method === 'picker'
          ? `Saved ${archive.label} to your device.`
          : `Downloaded ${archive.label} monthly file.`,
        'success'
      );
    }
  };

  const handleExportMarkdown = (archive: MonthlyArchiveFile) => {
    downloadMonthMarkdown(archive, state);
    showToast(`Exported ${archive.label} readable report (.md).`, 'success');
  };

  const handleExportCsv = (archive: MonthlyArchiveFile) => {
    downloadMonthCsv(archive, state);
    showToast(`Exported ${archive.label} spreadsheet (.csv).`, 'success');
  };

  const handleSavePreviewToVault = async () => {
    if (!previewArchive) return;
    setSavingVault(true);
    setFileError(null);
    try {
      const meta = await saveMonthToVault(previewArchive);
      await refreshVault();
      setPreviewSourceName(meta.fileName);
      showToast(`Saved ${meta.label} to monthly storage.`, 'success');
    } catch {
      setFileError('Could not save this opened file to browser storage.');
    } finally {
      setSavingVault(false);
    }
  };

  const handleOpenDeviceFile = async () => {
    setFileError(null);
    const res = await openMonthFileFromDevice();
    if (res.status === 'cancelled') return;
    if (res.status === 'invalid') {
      setFileError(res.error);
      return;
    }
    if (res.status === 'picked') {
      setPreviewArchive(res.archive);
      setPreviewSourceName(`Opened from device · ${res.archive.monthKey}`);
      setSelectedMonth(res.archive.monthKey);
      showToast(`Opened ${res.archive.label}. Previewing below.`, 'info');
      return;
    }
    // Fallback to standard hidden file input when picker API isn't supported
    fileInputRef.current?.click();
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFileError(null);
    if (file.size > MAX_IMPORT_BYTES) {
      setFileError('File is too large (maximum 10 MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseMonthlyArchiveText(String(reader.result || ''));
        if (!parsed) {
          setFileError('This file is not a valid monthly storage file.');
          return;
        }
        setPreviewArchive(parsed);
        setPreviewSourceName(`Opened file · ${file.name}`);
        setSelectedMonth(parsed.monthKey);
        showToast(`Opened ${parsed.label}. Previewing below.`, 'info');
      } catch {
        setFileError('Could not read this JSON file.');
      }
    };
    reader.readAsText(file);
  };

  const handlePreviewVaultEntry = async (entry: VaultEntryMeta) => {
    if (previewArchive && previewSourceName === entry.fileName) {
      setPreviewArchive(null);
      setPreviewSourceName(null);
      return;
    }
    const loaded = await readVaultMonth(entry.fileName);
    if (!loaded) {
      setFileError('Could not open that saved monthly file.');
      return;
    }
    setPreviewArchive(loaded);
    setPreviewSourceName(entry.fileName);
  };

  const handleRequestRestoreFromEntry = async (entry: VaultEntryMeta) => {
    const loaded = await readVaultMonth(entry.fileName);
    if (!loaded) {
      setFileError('Could not read that monthly file to restore.');
      return;
    }
    setPendingRestore(loaded);
  };

  const handleDownloadVaultEntry = async (entry: VaultEntryMeta) => {
    const loaded = await readVaultMonth(entry.fileName);
    if (!loaded) {
      setFileError('Could not read that saved monthly file.');
      return;
    }
    await handleSaveToDevice(loaded);
  };

  const handleDeleteVaultEntry = async (fileName: string, label: string) => {
    await deleteVaultMonth(fileName);
    if (previewSourceName === fileName) {
      setPreviewArchive(null);
      setPreviewSourceName(null);
    }
    setConfirmDeleteName(null);
    await refreshVault();
    showToast(`Removed saved file for ${label}.`, 'info');
  };

  const s = liveArchive.summary;
  const isEmptyMonth =
    s.activeDays === 0 &&
    s.totalHours === 0 &&
    s.sessionsCount === 0 &&
    s.tasksTotal === 0 &&
    s.testsCount === 0 &&
    s.errorsLogged === 0;

  return (
    <section className="pr-panel p-4 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="pr-heading-sm flex items-center gap-2 text-base font-bold text-ink">
            <FileArchive className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>Monthly Files</span>
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-ink-secondary">
            Save an entire month of logs, sessions, tasks, tests, habits, and reviews into one browser file so you can preview, export, or restore any month anytime.
          </p>
        </div>
        {storageInfo && (
          <div className="flex items-center gap-1.5 text-[11px] text-ink-muted">
            <HardDrive className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {storageInfo.backendLabel}
              {typeof storageInfo.usedBytes === 'number'
                ? ` · ${formatBytes(storageInfo.usedBytes)} used`
                : ''}
            </span>
          </div>
        )}
      </div>

      {/* Month Picker + Quick Active Month Jumps */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="pr-segmented inline-flex items-center gap-1 rounded-full p-1">
            <button
              type="button"
              onClick={() => setSelectedMonth((m) => shiftMonthKey(m, -1))}
              aria-label="Previous month"
              className="pr-pill inline-flex h-8 w-8 items-center justify-center text-ink-secondary hover:bg-surface hover:text-ink cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="min-w-[138px] px-2 text-center text-xs font-semibold text-ink tabular-nums">
              {formatMonthLabel(selectedMonth)}
            </span>
            <button
              type="button"
              onClick={() => setSelectedMonth((m) => shiftMonthKey(m, 1))}
              aria-label="Next month"
              className="pr-pill inline-flex h-8 w-8 items-center justify-center text-ink-secondary hover:bg-surface hover:text-ink cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {selectedMonth !== toMonthKey(selectedDate) && (
            <button
              type="button"
              onClick={() => setSelectedMonth(toMonthKey(selectedDate))}
              className="pr-pill px-2.5 py-1.5 text-[11px] font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              Current month
            </button>
          )}
        </div>

        {availableMonths.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-ink-muted">Jump to:</span>
            {availableMonths.slice(0, 5).map((mKey) => {
              const active = mKey === selectedMonth;
              return (
                <button
                  key={mKey}
                  type="button"
                  onClick={() => setSelectedMonth(mKey)}
                  className={`pr-pill px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer tabular-nums ${
                    active
                      ? 'bg-ink text-surface'
                      : 'bg-surface-muted/75 text-ink-secondary hover:text-ink'
                  }`}
                >
                  {formatMonthLabel(mKey)}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Single-Plane Month Summary Strip */}
      <div className="grid grid-cols-2 divide-y divide-line/60 rounded-2xl bg-surface-muted/40 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3.5">
          <p className="text-[11px] font-medium text-ink-muted">Active Days</p>
          <p className="mt-1 font-mono text-xl font-bold text-ink tabular-nums">
            {s.activeDays}
          </p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-[11px] font-medium text-ink-muted">Focus Time</p>
          <p className="mt-1 font-mono text-xl font-bold text-ink tabular-nums">
            {s.totalHours.toFixed(1)}h
          </p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-[11px] font-medium text-ink-muted">Sessions &amp; Tasks</p>
          <p className="mt-1 font-mono text-xl font-bold text-ink tabular-nums">
            {s.sessionsCount}
            <span className="ml-1.5 text-xs font-medium text-ink-muted">
              / {s.tasksDone}/{s.tasksTotal}
            </span>
          </p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-[11px] font-medium text-ink-muted">Tests &amp; Reviews</p>
          <p className="mt-1 font-mono text-xl font-bold text-ink tabular-nums">
            {s.testsCount}
            <span className="ml-1.5 text-xs font-medium text-ink-muted">
              / {s.errorsLogged}
            </span>
          </p>
        </div>
      </div>

      {isEmptyMonth && (
        <p id="monthly-empty-hint" role="status" className="rounded-2xl bg-surface-muted/35 px-4 py-3 text-xs leading-relaxed text-ink-muted">
          No work is recorded for {formatMonthLabel(selectedMonth)} yet. Log a session, task, test, or review first — saving and exports unlock when this month has real entries. You can still open an existing monthly file below.
        </p>
      )}

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          disabled={savingVault || isEmptyMonth}
          aria-describedby={isEmptyMonth ? 'monthly-empty-hint' : undefined}
          title={isEmptyMonth ? 'Log work in this month before saving it' : undefined}
          onClick={() => void handleSaveToVault()}
          className="pr-pill inline-flex min-h-[38px] items-center gap-2 bg-primary px-4.5 py-2 text-xs font-semibold text-primary-ink shadow-xs transition-all hover:bg-primary-hover active:scale-[0.985] disabled:opacity-60 cursor-pointer"
        >
          <FileArchive className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {savingVault
              ? 'Saving…'
              : savedEntryForSelected
                ? `Update ${formatMonthLabel(selectedMonth)} File`
                : `Save ${formatMonthLabel(selectedMonth)}`}
          </span>
        </button>

        <button
          type="button"
          disabled={isEmptyMonth}
          aria-describedby={isEmptyMonth ? 'monthly-empty-hint' : undefined}
          onClick={() => void handleSaveToDevice(liveArchive)}
          className="pr-pill inline-flex min-h-[38px] items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
          <span>Save File to Device</span>
        </button>

        <button
          type="button"
          disabled={isEmptyMonth}
          aria-describedby={isEmptyMonth ? 'monthly-empty-hint' : undefined}
          onClick={() => handleExportMarkdown(liveArchive)}
          className="pr-pill inline-flex min-h-[38px] items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
          <FileText className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
          <span>Export Report (.md)</span>
        </button>

        <button
          type="button"
          disabled={isEmptyMonth}
          aria-describedby={isEmptyMonth ? 'monthly-empty-hint' : undefined}
          onClick={() => handleExportCsv(liveArchive)}
          className="pr-pill inline-flex min-h-[38px] items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
          <FileSpreadsheet className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
          <span>Export CSV</span>
        </button>

        <button
          type="button"
          onClick={() => void handleOpenDeviceFile()}
          className="pr-pill inline-flex min-h-[38px] items-center gap-1.5 px-3 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
        >
          <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Open File</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleFileInputChange}
          className="hidden"
          aria-hidden="true"
        />
      </div>

      {savedEntryForSelected && (
        <p className="text-[11px] text-ink-muted">
          Last saved in browser storage on{' '}
          {new Date(savedEntryForSelected.savedAt).toLocaleString()} ·{' '}
          {formatBytes(savedEntryForSelected.sizeBytes)}
        </p>
      )}

      {fileError && (
        <p role="alert" className="rounded-xl bg-alert-soft px-3.5 py-2.5 text-xs font-medium text-alert">
          {fileError}
        </p>
      )}

      {/* Saved Private Vault Files List */}
      <div className="space-y-3 pt-2 border-t border-line/60">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <h3 className="text-xs font-semibold text-ink">
            Saved Monthly Files
          </h3>
          <span className="font-mono text-[11px] text-ink-muted tabular-nums">
            {vaultEntries.length} file{vaultEntries.length === 1 ? '' : 's'}
          </span>
        </div>

        {loadingVault ? (
          <p role="status" aria-busy="true" className="text-xs text-ink-muted py-2">Loading saved months…</p>
        ) : vaultEntries.length === 0 ? (
          <div className="rounded-2xl bg-surface-muted/35 px-4 py-4">
            <p className="text-xs leading-relaxed text-ink-muted">
              No monthly files saved yet. Save a month with real work, or open a monthly file from your device.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={savingVault || isEmptyMonth} aria-describedby={isEmptyMonth ? 'monthly-empty-hint' : undefined} onClick={() => void handleSaveToVault()} className="pr-pill inline-flex min-h-[44px] items-center gap-1.5 bg-primary px-3.5 py-2 text-xs font-semibold text-primary-ink disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer">
                <FileArchive className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Save {formatMonthLabel(selectedMonth)}</span>
              </button>
              <button type="button" onClick={() => void handleOpenDeviceFile()} className="pr-pill inline-flex min-h-[44px] items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer">
                <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open monthly file</span>
              </button>
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-line/60">
            {vaultEntries.map((entry) => {
              const isPreviewing = previewSourceName === entry.fileName;
              const isConfirmingDelete = confirmDeleteName === entry.fileName;
              return (
                <li key={entry.fileName} className="py-3">
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink">
                        {entry.label}
                        <span className="ml-2 font-mono text-[11px] font-normal text-ink-muted tabular-nums">
                          {formatBytes(entry.sizeBytes)}
                        </span>
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
                        {entry.summary.activeDays} active day{entry.summary.activeDays === 1 ? '' : 's'} ·{' '}
                        {entry.summary.totalHours.toFixed(1)}h focus ·{' '}
                        {entry.summary.sessionsCount} session{entry.summary.sessionsCount === 1 ? '' : 's'} ·{' '}
                        Saved {new Date(entry.savedAt).toLocaleDateString()}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handlePreviewVaultEntry(entry)}
                        className="pr-pill inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
                      >
                        {isPreviewing ? (
                          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{isPreviewing ? 'Hide' : 'Preview'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleRequestRestoreFromEntry(entry)}
                        className="pr-pill inline-flex items-center gap-1 border border-line bg-surface px-2.5 py-1.5 text-[11px] font-medium text-ink hover:border-line-strong hover:bg-surface-muted cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>Restore</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDownloadVaultEntry(entry)}
                        aria-label={`Download ${entry.label} file`}
                        className="pr-pill inline-flex items-center gap-1 p-1.5 text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>

                      {isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteVaultEntry(entry.fileName, entry.label)}
                            className="pr-pill bg-alert px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteName(null)}
                            className="pr-pill px-2 py-1 text-[11px] font-medium text-ink-muted hover:text-ink cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteName(entry.fileName)}
                          aria-label={`Delete saved file for ${entry.label}`}
                          className="pr-pill inline-flex items-center p-1.5 text-ink-muted hover:bg-alert-soft hover:text-alert cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Expandable Inline Day-by-Day Preview */}
      {previewArchive && (
        <div className="rounded-2xl bg-surface-muted/45 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-ink">
                {previewArchive.label} — Full Month Preview
              </h3>
              <p className="mt-0.5 text-[11px] text-ink-muted">
                {previewArchive.summary.activeDays} active days ·{' '}
                {previewArchive.summary.totalHours.toFixed(1)}h total ·{' '}
                {previewArchive.summary.tasksDone}/{previewArchive.summary.tasksTotal} tasks ·{' '}
                {previewArchive.summary.testsCount} tests
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {previewSourceName && previewSourceName.startsWith('Opened') && (
                <button
                  type="button"
                  disabled={savingVault}
                  onClick={() => void handleSavePreviewToVault()}
                  className="pr-pill inline-flex items-center gap-1 border border-line bg-surface px-3 py-1.5 text-[11px] font-medium text-ink hover:bg-surface-muted cursor-pointer"
                >
                  <FileArchive className="h-3 w-3" aria-hidden="true" />
                  <span>Save Here</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setPendingRestore(previewArchive)}
                className="pr-pill inline-flex items-center gap-1 bg-primary px-3 py-1.5 text-[11px] font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Restore This Month</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportMarkdown(previewArchive)}
                className="pr-pill inline-flex items-center gap-1 bg-surface px-3 py-1.5 text-[11px] font-medium text-ink hover:bg-surface-muted cursor-pointer"
              >
                <FileText className="h-3 w-3" aria-hidden="true" />
                <span>.md</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportCsv(previewArchive)}
                className="pr-pill inline-flex items-center gap-1 bg-surface px-3 py-1.5 text-[11px] font-medium text-ink hover:bg-surface-muted cursor-pointer"
              >
                <FileSpreadsheet className="h-3 w-3" aria-hidden="true" />
                <span>.csv</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewArchive(null);
                  setPreviewSourceName(null);
                }}
                className="pr-pill px-2.5 py-1.5 text-[11px] font-medium text-ink-muted hover:text-ink cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>

          {(previewArchive.monthNote?.target1 ||
            previewArchive.monthNote?.target2 ||
            previewArchive.monthNote?.reflection?.trim()) && (
            <div className="space-y-1 border-b border-line/60 pb-3 text-xs text-ink-secondary">
              {previewArchive.monthNote?.target1 && (
                <p>
                  <span className="font-semibold text-ink">Target 1:</span>{' '}
                  {previewArchive.monthNote.target1}
                </p>
              )}
              {previewArchive.monthNote?.target2 && (
                <p>
                  <span className="font-semibold text-ink">Target 2:</span>{' '}
                  {previewArchive.monthNote.target2}
                </p>
              )}
              {previewArchive.monthNote?.reflection?.trim() && (
                <p className="italic text-ink-muted">
                  “{previewArchive.monthNote.reflection.trim()}”
                </p>
              )}
            </div>
          )}

          {previewDigest.length === 0 ? (
            <p className="text-xs text-ink-muted">
              No daily entries were recorded inside this monthly file. Restoring it will not add daily logs; check the month note and summary above before restoring.
            </p>
          ) : (
            <div className="max-h-72 overflow-y-auto pr-1 divide-y divide-line/60">
              {previewDigest.map((day) => (
                <div key={day.date} className="py-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                    <span className="font-mono font-semibold text-ink tabular-nums">
                      {day.date}
                    </span>
                    <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                      {(day.minutes / 60).toFixed(1)}h · {day.sessions} session{day.sessions === 1 ? '' : 's'} · {day.completedBlocks} block{day.completedBlocks === 1 ? '' : 's'}
                    </span>
                  </div>
                  {day.highlights.length > 0 && (
                    <ul className="mt-1 space-y-0.5 text-[11px] text-ink-secondary">
                      {day.highlights.map((h, i) => (
                        <li key={i} className="truncate">
                          {h}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingRestore)}
        title={`Restore ${pendingRestore?.label || 'this month'}?`}
        description="This updates only the logs, tasks, tests, habits, and reviews from that month. All other months in your workspace stay untouched."
        confirmLabel="Restore Month"
        onConfirm={() => {
          if (pendingRestore) {
            mergeMonthlyArchive(pendingRestore);
          }
          setPendingRestore(null);
        }}
        onCancel={() => setPendingRestore(null)}
      />
    </section>
  );
}
