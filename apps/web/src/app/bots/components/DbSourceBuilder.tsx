'use client';

import { useEffect, useState } from 'react';
import { Play, Trash2 } from 'lucide-react';
import { PasswordInput } from '@/components/PasswordInput';
import { apiFetch } from '@/lib/api';
import { buildDbConnectionUrl } from '../constants';
import type { DbSourceDraftState, DbSourceType } from '../types';

interface DbSourceBuilderProps {
  draft: DbSourceDraftState;
  onChange: (next: DbSourceDraftState) => void;
  editingSourceId?: string | null;
  errorMessage?: string;
  onErrorChange?: (msg: string) => void;
}

export function DbSourceBuilder({
  draft,
  onChange,
  editingSourceId,
  errorMessage = '',
  onErrorChange,
}: DbSourceBuilderProps) {
  const [sqlEditorTab, setSqlEditorTab] = useState<'query' | 'results' | 'logs'>(
    draft.dbType === 'rest_api' ? 'results' : 'query',
  );
  const [dbConnTesting, setDbConnTesting] = useState(false);
  const [dbConnStatus, setDbConnStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [dbTesting, setDbTesting] = useState(false);
  const [dbPreviewRows, setDbPreviewRows] = useState<Array<Record<string, unknown>> | null>(null);
  const [dbPreviewCols, setDbPreviewCols] = useState<string[]>([]);
  const [dbQueryLogs, setDbQueryLogs] = useState<string[]>([]);

  useEffect(() => {
    setDbConnStatus(null);
    setDbPreviewRows(null);
    setDbPreviewCols([]);
    setSqlEditorTab(draft.dbType === 'rest_api' ? 'results' : 'query');
  }, [editingSourceId, draft.dbType]);

  const patch = (partial: Partial<DbSourceDraftState>) => {
    onChange({ ...draft, ...partial });
  };

  const handleDbTypeChange = (nextType: DbSourceType) => {
    setDbConnStatus(null);
    if (nextType === 'rest_api') {
      setSqlEditorTab('results');
      onChange({ ...draft, dbType: nextType, queryMode: 'sql' });
      return;
    }

    const nextPort =
      nextType === 'postgresql'
        ? draft.dbPort === '3306'
          ? '5432'
          : draft.dbPort
        : draft.dbPort === '5432'
          ? '3306'
          : draft.dbPort;
    const nextUser =
      nextType === 'postgresql'
        ? draft.dbUser === 'root'
          ? 'postgres'
          : draft.dbUser
        : draft.dbUser === 'postgres'
          ? 'root'
          : draft.dbUser;

    setSqlEditorTab('query');
    onChange({ ...draft, dbType: nextType, dbPort: nextPort, dbUser: nextUser });
  };

  const handleTestConnectionOnly = async () => {
    setDbConnTesting(true);
    setDbConnStatus(null);
    try {
      const res = await apiFetch<{ ok: boolean; latencyMs: number }>(
        '/bots/db-sources/test-connection',
        {
          method: 'POST',
          body: JSON.stringify({
            dbType: draft.dbType,
            sourceId: editingSourceId ?? undefined,
            connectionUrl:
              draft.dbType === 'rest_api'
                ? buildDbConnectionUrl(draft)
                : editingSourceId && !draft.dbPassword
                  ? undefined
                  : buildDbConnectionUrl(draft),
          }),
        },
      );
      setDbConnStatus({
        ok: true,
        msg: `Koneksi ${draft.dbType.toUpperCase()} berhasil! (${res.latencyMs}ms)`,
      });
    } catch (err) {
      setDbConnStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Koneksi gagal.',
      });
    } finally {
      setDbConnTesting(false);
    }
  };

  const handlePreviewDb = async () => {
    setDbTesting(true);
    onErrorChange?.('');
    setDbPreviewRows(null);
    const ts = new Date().toLocaleTimeString('id-ID');
    try {
      const res = await apiFetch<{
        rows: Array<Record<string, unknown>>;
        columns: string[];
        executionMs: number;
      }>('/bots/db-sources/preview', {
        method: 'POST',
        body: JSON.stringify({
          dbType: draft.dbType,
          sourceId: editingSourceId ?? undefined,
          connectionUrl:
            draft.dbType === 'rest_api'
              ? buildDbConnectionUrl(draft)
              : editingSourceId && !draft.dbPassword
                ? undefined
                : buildDbConnectionUrl(draft),
          customSql:
            draft.dbType === 'rest_api'
              ? undefined
              : draft.queryMode === 'sql'
                ? draft.customSql
                : undefined,
          columnMappings:
            draft.dbType === 'rest_api' || draft.queryMode === 'sql'
              ? draft.columnMappings.filter((m) => m.column.trim())
              : undefined,
          tableName:
            draft.dbType !== 'rest_api' && draft.queryMode === 'simple'
              ? draft.dbTable
              : undefined,
          nameColumn:
            draft.dbType !== 'rest_api' && draft.queryMode === 'simple'
              ? draft.dbNameCol
              : undefined,
          priceColumn:
            draft.dbType !== 'rest_api' && draft.queryMode === 'simple'
              ? draft.dbPriceCol
              : undefined,
          stockColumn:
            draft.dbType !== 'rest_api' && draft.queryMode === 'simple'
              ? draft.dbStockCol || undefined
              : undefined,
          descriptionColumn:
            draft.dbType !== 'rest_api' && draft.queryMode === 'simple'
              ? draft.dbDescCol || undefined
              : undefined,
        }),
      });
      const cols =
        res.columns.length > 0 ? res.columns : res.rows[0] ? Object.keys(res.rows[0]) : [];
      setDbPreviewRows(res.rows);
      setDbPreviewCols(cols);
      if (cols.length > 0) {
        const allMatch = draft.columnMappings.every((m) => cols.includes(m.column));
        if (!allMatch || draft.columnMappings.length === 0) {
          onChange({
            ...draft,
            columnMappings: cols.map((col, idx) => ({
              column: col,
              label: col,
              isSearchable: idx === 0,
              format:
                col.toLowerCase().includes('price') || col.toLowerCase().includes('harga')
                  ? 'currency'
                  : 'text',
            })),
          });
        }
      }
      setDbQueryLogs((prev) => [
        `[${ts}] OK: ${res.rows.length} baris dikembalikan (${res.executionMs} ms)`,
        ...prev,
      ]);
      if (draft.queryMode === 'sql') setSqlEditorTab('results');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menjalankan query.';
      onErrorChange?.(msg);
      setDbQueryLogs((prev) => [`[${ts}] ERROR: ${msg}`, ...prev]);
      if (draft.queryMode === 'sql') setSqlEditorTab('logs');
    } finally {
      setDbTesting(false);
    }
  };

  const canTestOrPreview =
    draft.dbType === 'rest_api'
      ? Boolean(draft.apiUrl.trim())
      : Boolean(draft.dbDatabase && draft.dbHost);

  return (
    <div className="space-y-3">
      <div className="space-y-2.5 rounded-xl border border-border bg-muted/40 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {draft.dbType === 'rest_api' ? 'Koneksi Endpoint API' : 'Koneksi Database'}
          </span>
          <select
            value={draft.dbType}
            onChange={(e) => handleDbTypeChange(e.target.value as DbSourceType)}
            className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
          >
            <option value="postgresql">PostgreSQL</option>
            <option value="mysql">MySQL</option>
            <option value="mariadb">MariaDB</option>
            <option value="rest_api">Endpoint API (REST / JSON)</option>
          </select>
        </div>

        {draft.dbType === 'rest_api' ? (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
              <div className="sm:col-span-3">
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  URL Endpoint API
                </label>
                <input
                  required
                  type="url"
                  placeholder="https://api.tokoanda.com/v1/products"
                  value={draft.apiUrl}
                  onChange={(e) => patch({ apiUrl: e.target.value })}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  Method
                </label>
                <select
                  value={draft.apiMethod}
                  onChange={(e) => patch({ apiMethod: e.target.value as 'GET' | 'POST' })}
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                >
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  Header Auth (Opsional)
                </label>
                <input
                  placeholder="Authorization atau X-API-Key"
                  value={draft.apiAuthHeaderName}
                  onChange={(e) => patch({ apiAuthHeaderName: e.target.value })}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  Token / API Key {editingSourceId ? '(Kosongkan jika tetap)' : '(Opsional)'}
                </label>
                <PasswordInput
                  placeholder={editingSourceId ? 'Tetap pakai token lama' : 'Bearer ... atau api_key'}
                  value={draft.apiAuthToken}
                  onChange={(e) => patch({ apiAuthToken: e.target.value })}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  JSON Data Path (Opsional)
                </label>
                <input
                  placeholder="Misal: data.items (kosong = otomatis)"
                  value={draft.apiDataPath}
                  onChange={(e) => patch({ apiDataPath: e.target.value })}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  Parameter Cari API (Opsional)
                </label>
                <input
                  placeholder="Misal: q atau search"
                  value={draft.apiSearchParam}
                  onChange={(e) => patch({ apiSearchParam: e.target.value })}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  Host name
                </label>
                <input
                  required
                  value={draft.dbHost}
                  onChange={(e) => patch({ dbHost: e.target.value })}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  Port
                </label>
                <input
                  required
                  type="number"
                  value={draft.dbPort}
                  onChange={(e) => patch({ dbPort: e.target.value })}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground tabular-nums focus:border-primary focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  User name
                </label>
                <input
                  required
                  value={draft.dbUser}
                  onChange={(e) => patch({ dbUser: e.target.value })}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  Password {editingSourceId ? '(Kosongkan jika tetap)' : ''}
                </label>
                <PasswordInput
                  placeholder={editingSourceId ? 'Tetap pakai password lama' : '••••••••'}
                  value={draft.dbPassword}
                  onChange={(e) => patch({ dbPassword: e.target.value })}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  Database name
                </label>
                <input
                  required
                  placeholder="sma_20260923"
                  value={draft.dbDatabase}
                  onChange={(e) => patch({ dbDatabase: e.target.value })}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  Database alias
                </label>
                <input
                  placeholder={
                    draft.dbDatabase
                      ? `${draft.dbDatabase} on ${draft.dbHost}:${draft.dbPort}`
                      : 'Alias Koneksi'
                  }
                  value={draft.dbAlias}
                  onChange={(e) => patch({ dbAlias: e.target.value })}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => void handleTestConnectionOnly()}
            disabled={!canTestOrPreview || dbConnTesting}
            className="rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground transition hover:bg-muted disabled:opacity-50"
          >
            {dbConnTesting ? 'Menguji...' : 'Test Koneksi'}
          </button>
          {dbConnStatus && (
            <span
              className={`text-xs font-medium tabular-nums ${
                dbConnStatus.ok
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {dbConnStatus.msg}
            </span>
          )}
        </div>
      </div>

      {draft.dbType !== 'rest_api' && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">Mode Query Builder</span>
          <div className="inline-flex rounded-lg border border-border bg-muted/60 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => patch({ queryMode: 'sql' })}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                draft.queryMode === 'sql'
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              SQL Query Editor (JOIN)
            </button>
            <button
              type="button"
              onClick={() => patch({ queryMode: 'simple' })}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                draft.queryMode === 'simple'
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Form Cepat (1 Tabel)
            </button>
          </div>
        </div>
      )}

      {draft.dbType === 'rest_api' || draft.queryMode === 'sql' ? (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-xl border border-slate-700 bg-[#1E1E1E] text-slate-100">
            <div className="flex items-center justify-between border-b border-slate-700 bg-[#252526] px-2 pt-1.5">
              <div className="flex items-center gap-1 text-xs">
                {(draft.dbType === 'rest_api'
                  ? (['results', 'logs'] as const)
                  : (['query', 'results', 'logs'] as const)
                ).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setSqlEditorTab(t)}
                    className={`rounded-t-md px-3 py-1.5 font-medium capitalize tabular-nums ${
                      sqlEditorTab === t
                        ? 'bg-[#1E1E1E] text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t === 'query'
                      ? 'Query'
                      : t === 'results'
                        ? `Results${dbPreviewRows ? ` (${dbPreviewRows.length})` : ''}`
                        : `Logs${dbQueryLogs.length > 0 ? ` (${dbQueryLogs.length})` : ''}`}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 pb-1">
                <button
                  type="button"
                  onClick={() => void handlePreviewDb()}
                  disabled={!canTestOrPreview || dbTesting}
                  className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:opacity-50"
                >
                  <Play className="h-3 w-3 fill-current" strokeWidth={1.75} />
                  {dbTesting ? 'Running...' : 'Play'}
                </button>
              </div>
            </div>

            {draft.dbType !== 'rest_api' && sqlEditorTab === 'query' && (
              <textarea
                rows={7}
                spellCheck={false}
                value={draft.customSql}
                onChange={(e) => patch({ customSql: e.target.value })}
                className="w-full resize-y bg-[#1E1E1E] p-3 font-mono text-xs leading-relaxed text-sky-200 outline-none"
              />
            )}

            {sqlEditorTab === 'results' && (
              <div className="max-h-52 overflow-auto p-3">
                {!dbPreviewRows || dbPreviewRows.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Belum ada hasil. Klik tombol Play untuk menjalankan query.
                  </p>
                ) : (
                  <table className="w-full text-left font-mono text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-slate-700 text-emerald-400">
                        {dbPreviewCols.map((col) => (
                          <th key={col} className="px-2 py-1.5">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {dbPreviewRows.map((row, idx) => (
                        <tr key={idx}>
                          {dbPreviewCols.map((col) => (
                            <td key={col} className="px-2 py-1.5 text-slate-200">
                              {row[col] !== null && row[col] !== undefined
                                ? String(row[col])
                                : '-'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {sqlEditorTab === 'logs' && (
              <div className="max-h-52 space-y-1 overflow-auto p-3 font-mono text-xs tabular-nums">
                {dbQueryLogs.length === 0 ? (
                  <p className="text-slate-400">Belum ada log eksekusi query.</p>
                ) : (
                  dbQueryLogs.map((l, i) => (
                    <div
                      key={i}
                      className={l.includes('ERROR') ? 'text-rose-400' : 'text-emerald-400'}
                    >
                      {l}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3 dark:border-emerald-800/40 dark:bg-emerald-950/20">
            <div className="mb-2 flex items-center justify-between">
              <div className="text-xs font-semibold text-emerald-900 dark:text-emerald-300">
                Terjemahan Arti Kolom untuk Bot
              </div>
              <button
                type="button"
                onClick={() =>
                  patch({
                    columnMappings: [
                      ...draft.columnMappings,
                      { column: '', label: '', isSearchable: false, format: 'text' },
                    ],
                  })
                }
                className="rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-semibold text-emerald-700 shadow-sm transition hover:bg-muted dark:text-emerald-300"
              >
                + Tambah Kolom
              </button>
            </div>
            <div className="space-y-2">
              {draft.columnMappings.map((m, idx) => (
                <div key={idx} className="grid grid-cols-12 items-center gap-1.5">
                  <input
                    placeholder="Kolom SQL"
                    list="detected-sql-cols"
                    value={m.column}
                    onChange={(e) => {
                      const next = [...draft.columnMappings];
                      next[idx] = { ...m, column: e.target.value };
                      patch({ columnMappings: next });
                    }}
                    className="col-span-4 rounded-lg border border-border bg-background px-2 py-1 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                  />
                  <input
                    placeholder="Arti (misal: Nama Barang)"
                    value={m.label}
                    onChange={(e) => {
                      const next = [...draft.columnMappings];
                      next[idx] = { ...m, label: e.target.value };
                      patch({ columnMappings: next });
                    }}
                    className="col-span-4 rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground focus:border-primary focus:outline-none"
                  />
                  <select
                    value={m.format}
                    onChange={(e) => {
                      const next = [...draft.columnMappings];
                      next[idx] = { ...m, format: e.target.value as 'text' | 'currency' };
                      patch({ columnMappings: next });
                    }}
                    className="col-span-2 rounded-lg border border-border bg-background px-1.5 py-1 text-[11px] text-foreground focus:border-primary focus:outline-none"
                  >
                    <option value="text">Teks</option>
                    <option value="currency">Rp</option>
                  </select>
                  <label className="col-span-1 flex cursor-pointer items-center justify-center gap-1 text-[10px] text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={m.isSearchable}
                      onChange={(e) => {
                        const next = [...draft.columnMappings];
                        next[idx] = { ...m, isSearchable: e.target.checked };
                        patch({ columnMappings: next });
                      }}
                      className="accent-primary"
                    />
                    Cari
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      patch({
                        columnMappings: draft.columnMappings.filter((_, i) => i !== idx),
                      })
                    }
                    className="col-span-1 flex justify-center text-muted-foreground transition hover:text-rose-600"
                    title="Hapus kolom"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              ))}
            </div>
            <datalist id="detected-sql-cols">
              {dbPreviewCols.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <input
            placeholder="Nama Tabel (misal: products)"
            value={draft.dbTable}
            onChange={(e) => patch({ dbTable: e.target.value })}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
          />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <input
              placeholder="Kolom Nama"
              value={draft.dbNameCol}
              onChange={(e) => patch({ dbNameCol: e.target.value })}
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
            />
            <input
              placeholder="Kolom Harga"
              value={draft.dbPriceCol}
              onChange={(e) => patch({ dbPriceCol: e.target.value })}
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
            />
            <input
              placeholder="Kolom Stok"
              value={draft.dbStockCol}
              onChange={(e) => patch({ dbStockCol: e.target.value })}
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
            />
            <input
              placeholder="Deskripsi"
              value={draft.dbDescCol}
              onChange={(e) => patch({ dbDescCol: e.target.value })}
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
            />
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {errorMessage}
        </div>
      )}
    </div>
  );
}
