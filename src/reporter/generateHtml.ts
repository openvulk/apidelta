import { sectionTitle } from '@/comparator/groupChanges';
import { getLocale, t } from '@/i18n';
import { type Change, type DiffLine, type Report, type ReportSection } from '@/types/report';
import { stableJson } from '@/reporter/formatSchema';

const escapeHtml = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
const renderLines = (lines: DiffLine[]): string => lines.map(({ action, text }) => `<div class="diff__line diff__line--${action}"><span class="diff__mark">${action === 'add' ? '+' : action === 'remove' ? '−' : ' '}</span><code>${escapeHtml(text)}</code></div>`).join('');

const changeTypes = {
  breaking: 'breaking',
  'non-breaking': 'nonBreaking',
  risky: 'risky',
  annotation: 'annotation',
  deprecated: 'deprecated',
  unclassified: 'unclassified',
} as const;

const typeLabel = (type: string): string =>
  Object.hasOwn(changeTypes, type) ? t(changeTypes[type as keyof typeof changeTypes]) : type;

const actionLabel = (action: string): string =>
  action === 'add' || action === 'remove' || action === 'replace' ? t(action) : action;

const renderChanges = (changes: Change[]): string => `<ul class="changes">${changes.map((change) => `<li data-type="${escapeHtml(change.type)}"><span class="changes__type">${escapeHtml(typeLabel(change.type))}</span> ${escapeHtml(change.description ?? `${actionLabel(change.action)}: ${change.path.join(' / ')}`)}<small>${escapeHtml((change.origin?.after ?? change.origin?.before ?? change.path).join(' / '))}</small><details><summary>${t('beforeAfter')}</summary><pre dir="ltr">${escapeHtml(stableJson(change.before))}\n→\n${escapeHtml(stableJson(change.after))}</pre></details></li>`).join('')}</ul>`;

// Copy the complete new TypeScript-like contract, independent of display filters.
const renderSection = (section: ReportSection): string => {
  const currentSchema = section.copySchema;
  const copyButton = currentSchema
    ? `<button type="button" class="section__copy" data-copy-schema="${escapeHtml(currentSchema)}" title="${escapeHtml(t('copySchemaTitle'))}">${t('copySchema')}</button><span class="section__copy-status" role="status"></span>`
    : '';

  return `<section class="section"><div class="section__header"><h3>${escapeHtml(sectionTitle(section.path, t))} ${section.schemaName ? `<small>${escapeHtml(section.schemaName)}</small>` : ''}</h3><div class="section__actions">${copyButton}</div></div>${renderChanges(section.changes)}${section.schemaLines.length ? `<div dir="ltr" class="diff diff--typescript">${renderLines(section.schemaLines)}</div>` : ''}<div dir="ltr" class="diff diff--json${section.schemaLines.length ? ' diff--alternative' : ''}">${renderLines(section.jsonLines)}</div></section>`;
};

const renderAcceptCommand = (command: string, label: string): string => {
  const copyLabel = escapeHtml(t('copyCommand'));
  return `<div class="accept__command">
    <small>${escapeHtml(label)}</small><code dir="ltr">${escapeHtml(command)}</code>
    <button type="button" class="accept__copy" data-copy-text="${escapeHtml(command)}" aria-label="${copyLabel}" title="${copyLabel}">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 4H6a2 2 0 0 0-2 2v10"/></svg>
    </button>
    <span class="accept__status" role="status"></span>
  </div>`;
};

export const generateHtml = (report: Report, apiId: string): string => {
  const snapshotFormat = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC' });
  const snapshotTime = (iso: string): string => `<time datetime="${escapeHtml(iso)}"><bdi>${escapeHtml(snapshotFormat.format(new Date(iso)))} UTC</bdi></time>`;
  const operations = report.operations.map((operation) => `<details class="operation" data-types="${escapeHtml([...new Set(operation.changes.map((change) => change.type))].join(' '))}" data-method="${escapeHtml(operation.method)}"><summary><span class="operation__method operation__method--${operation.method}">${operation.method.toUpperCase()}</span><strong><bdi dir="ltr">${escapeHtml(operation.path)}</bdi></strong><span class="operation__count">${operation.changes.length} · ${t(operation.action)}</span><small>${escapeHtml(operation.summary)}</small></summary>${operation.sections.map(renderSection).join('')}</details>`).join('');
  const types = [...new Set([...report.operations.flatMap((operation) => operation.changes), ...report.componentChanges, ...report.otherChanges].map((change) => change.type))].sort();
  const typeOptions = types.map((type) => `<option value="${escapeHtml(type)}">${escapeHtml(typeLabel(type))}</option>`).join('');
  return `<!doctype html>
<html lang="${getLocale()}" dir="${getLocale() === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ApiDelta — ${escapeHtml(report.apiName)}</title>
<style>
:root{color-scheme:light dark;--bg:#f4f6f9;--panel:#fff;--text:#202b39;--muted:#58677a;--border:#dce2e9;--add:#dcfce7;--add-text:#166534;--remove:#fee2e2;--remove-text:#991b1b;--code:#f8fafc}
@media(prefers-color-scheme:dark){:root{--bg:#10151e;--panel:#19212d;--text:#e5eaf2;--muted:#a9b5c5;--border:#344153;--add:#173c2b;--add-text:#a7f3c1;--remove:#48252c;--remove-text:#fecaca;--code:#131b25}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,sans-serif}main{max-width:1250px;margin:auto;padding:28px 18px 60px}h1{margin:0;font-size:28px}h2{font-size:19px;margin:26px 0 12px}h3{font-size:15px;margin:0 0 10px}small{display:block;color:var(--muted);overflow-wrap:anywhere}button,input,select{font:inherit;color:inherit;background:var(--panel);border:1px solid var(--border);border-radius:7px;padding:8px 11px}button{cursor:pointer}label{display:flex;align-items:center;gap:6px}.stats{display:flex;gap:12px;flex-wrap:wrap;margin:20px 0}.stats__item{background:var(--panel);border:1px solid var(--border);border-radius:8px;padding:13px 20px;min-width:145px}.stats__item b{display:block;font-size:25px}.toolbar{position:sticky;top:0;z-index:100;box-shadow:0 3px 10px rgba(0,0,0,.08);display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding:12px;background:var(--panel);border:1px solid var(--border);border-radius:8px;margin-bottom:16px}.toolbar input[type=search]{flex:1;min-width:200px}.operation,.extra{border:1px solid var(--border);background:var(--panel);border-radius:8px;margin:9px 0;overflow:hidden}.operation>summary,.extra>summary{cursor:pointer;padding:14px;overflow-wrap:anywhere}.operation__method{display:inline-block;font-size:12px;font-weight:750;margin:0 10px 0 6px;padding:3px 8px;border-radius:4px;background:#dbeafe;color:#1e40af}.operation__method--post{background:#dcfce7;color:#166534}.operation__method--put,.operation__method--patch{background:#fef3c7;color:#92400e}.operation__method--delete{background:#fee2e2;color:#991b1b}.operation__count{float:inline-end;color:var(--muted);margin-inline-start:10px}.section__header{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}.section__actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.section__copy{font-size:13px}.section__copy-status{font-size:12px;color:var(--muted)}.copy-dialog{width:min(720px,92vw);color:var(--text);background:var(--panel);border:1px solid var(--border);border-radius:8px;padding:18px}.copy-dialog::backdrop{background:rgba(0,0,0,.5)}.copy-dialog__text{display:block;width:100%;height:45vh;margin:12px 0;background:var(--code);color:var(--text);font:13px/1.5 monospace}.section{border-top:1px solid var(--border);padding:16px}.diff{background:var(--code);border:1px solid var(--border);border-radius:6px;overflow:auto;padding:6px 0;font:13px/1.65 ui-monospace,Consolas,monospace}.diff__line{display:flex;min-width:max-content;padding:0 12px;white-space:pre}.diff__mark{display:inline-block;width:25px;flex-shrink:0;user-select:none}.diff__line--add{background:var(--add);color:var(--add-text)}.diff__line--remove{background:var(--remove);color:var(--remove-text)}.diff--alternative{display:none}.view-json .diff--alternative{display:block}.view-json .diff--typescript{display:none}.changes-only .diff__line--unchanged{display:none}.changes{padding-left:22px;font-size:13px;overflow-wrap:anywhere}.changes li{margin:8px 0}.changes__type{font-weight:bold}.changes pre{white-space:pre-wrap;background:var(--code);padding:10px}.extra .changes{padding:0 35px 12px}.diagnostics{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--panel);padding:12px;border:1px solid var(--border)}[hidden]{display:none!important}
.snapshots{display:flex;flex-wrap:wrap;gap:8px 24px;margin:12px 0}.snapshots dt{font-size:13px;color:var(--muted)}.snapshots dd{margin:0}
.accept{margin:20px 0;padding:16px;background:var(--panel);border:1px solid var(--border);border-radius:8px}.accept h2{margin:0 0 8px}.accept p{margin:8px 0;color:var(--muted);font-size:13px}
.accept__command{position:relative;margin-top:8px;background:var(--code);border:1px solid var(--border);border-radius:6px;padding:6px 46px 6px 12px}.accept__command code{display:inline-block;overflow-wrap:anywhere;user-select:all;font:14px/1.5 ui-monospace,Consolas,monospace}
.accept__copy{position:absolute;top:6px;right:6px;display:grid;place-items:center;width:30px;height:30px;padding:0}.accept__copy:hover{border-color:var(--muted)}
.accept__status{display:block;font-size:12px;color:var(--muted)}.accept__status:empty{display:none}
</style></head><body><main data-copied="${escapeHtml(t('copied'))}">
<h1>${escapeHtml(report.apiName)}</h1><p>OpenAPI ${escapeHtml(report.openapi)} · ${escapeHtml(report.generatedAt)} · ${report.durationMs.toFixed(2)} ms</p>
<dl class="snapshots">
  <div><dt>${t('beforeSnapshot')}</dt><dd>${snapshotTime(report.beforeSnapshotAt)}</dd></div>
  <div><dt>${t('afterSnapshot')}</dt><dd>${snapshotTime(report.afterSnapshotAt)}</dd></div>
</dl>
<div class="stats"><div class="stats__item"><b>${report.operations.length}</b>${t('operations')}</div><div class="stats__item"><b>${report.totalChanges}</b>${t('diffEntries')}</div>${(report.ignoredChanges ?? 0) > 0 ? `<div class="stats__item"><b>${report.ignoredChanges}</b>${t('ignored')}</div>` : ''}<div class="stats__item"><b>${report.componentChanges.length}</b>${t('components')}</div><div class="stats__item"><b>${report.otherChanges.length}</b>${t('otherChanges')}</div></div>
<section class="accept" aria-labelledby="accept-title"><h2 id="accept-title">${t('acceptTitle')}</h2><p>${escapeHtml(t('acceptInstructions', { id: apiId }))}</p>${renderAcceptCommand(`npm run api:accept -- ${apiId}`, t('acceptScript'))}${renderAcceptCommand(`npx apidelta accept ${apiId}`, t('acceptDirect'))}<p>${t('acceptNote')}</p></section>
${report.diagnostics ? `<h2>${t('diagnostics')}</h2><pre dir="ltr" class="diagnostics">${escapeHtml(report.diagnostics)}</pre>` : ''}
<div class="toolbar"><input id="search" type="search" placeholder="${escapeHtml(t('searchPlaceholder'))}" aria-label="${escapeHtml(t('reportSearch'))}"><select id="method" aria-label="${escapeHtml(t('httpMethod'))}"><option value="">${t('allMethods')}</option>${['get','post','put','patch','delete','head','options','trace'].map((method) => `<option value="${method}">${method.toUpperCase()}</option>`).join('')}</select><select id="severity" aria-label="${escapeHtml(t('severity'))}"><option value="">${t('allCategories')}</option>${typeOptions}</select><label><input id="only" type="checkbox">${t('changesOnly')}</label><label><input id="json" type="checkbox">JSON Schema</label><button id="expand">${t('expand')}</button><button id="collapse">${t('collapse')}</button></div>
<p id="visible" aria-live="polite" data-template="${escapeHtml(t('visibleOperations'))}"></p><div id="operations">${operations || `<p>${t('noChangedOperations')}</p>`}</div>
<details class="extra"><summary>${t('components')} (${report.componentChanges.length})</summary>${renderChanges(report.componentChanges)}</details><details class="extra"><summary>${t('otherChanges')} (${report.otherChanges.length})</summary>${renderChanges(report.otherChanges)}</details>
<dialog id="copy-dialog" class="copy-dialog"><h3>${t('copyText')}</h3><p>${t('copyFallback')}</p><textarea dir="ltr" id="copy-text" class="copy-dialog__text" readonly aria-label="${escapeHtml(t('copyTextLabel'))}"></textarea><form method="dialog"><button type="submit">${t('close')}</button></form></dialog>
<script>
const operations = Array.from(document.querySelectorAll('.operation'));
const search = document.getElementById('search');
const method = document.getElementById('method');
const severity = document.getElementById('severity');
const visible = document.getElementById('visible');
const update = () => {
  const query = search.value.toLowerCase().trim();
  let count = 0;
  for (const operation of operations) {
    const match = (!query || operation.textContent.toLowerCase().includes(query)) && (!method.value || operation.dataset.method === method.value) && (!severity.value || operation.dataset.types.split(' ').includes(severity.value));
    operation.hidden = !match;
    if (match) count++;
  }
  visible.textContent = visible.dataset.template.replaceAll('{count}', count).replaceAll('{total}', operations.length);
};
search.addEventListener('input', update); method.addEventListener('change', update); severity.addEventListener('change', update);
document.getElementById('only').addEventListener('change', (event) => document.body.classList.toggle('changes-only', event.target.checked));
document.getElementById('json').addEventListener('change', (event) => document.body.classList.toggle('view-json', event.target.checked));
document.getElementById('expand').addEventListener('click', () => operations.filter((operation) => !operation.hidden).forEach((operation) => operation.open = true));
document.getElementById('collapse').addEventListener('click', () => operations.forEach((operation) => operation.open = false));
const copyText = async (value) => {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch { /* Local files may lack Clipboard API permission. */ }
  }
  const previous = document.activeElement;
  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.readOnly = true;
  textarea.style.cssText = 'position:fixed;left:0;top:0;opacity:0;pointer-events:none;';
  document.body.append(textarea);
  try {
    textarea.focus();
    textarea.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
    if (previous instanceof HTMLElement) previous.focus({preventScroll:true});
  }
};

const bindCopy = (selector, dataKey, statusSelector) => {
  document.querySelectorAll(selector).forEach((button) => {
    button.addEventListener('click', async () => {
      const value = button.dataset[dataKey];
      if (value === undefined) return;
      const status = button.parentElement.querySelector(statusSelector);
      status.textContent = '';
      if (await copyText(value)) {
        status.textContent = document.querySelector('main').dataset.copied;
      } else {
        const dialog = document.getElementById('copy-dialog');
        const textarea = document.getElementById('copy-text');
        textarea.value = value;
        if (!dialog.open) dialog.showModal();
        textarea.focus();
        textarea.select();
      }
    });
  });
};
bindCopy('.section__copy', 'copySchema', '.section__copy-status');
bindCopy('.accept__copy', 'copyText', '.accept__status');
update();
</script></main></body></html>`;
};
