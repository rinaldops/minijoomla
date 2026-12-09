/*
 * Módulo `mod_mj_group_viewer` — grupos do site atual.
 *
 * Origem (react-graph-groupviewer): busca de grupos do Azure AD via
 * Microsoft Graph, detalhes do grupo escolhido, membros e exportação CSV.
 * Aqui os grupos são os **grupos do SharePoint do site** (ordem da frente):
 * `/_api/web/sitegroups` e `/_api/web/sitegroups(<id>)/users`, somente
 * leitura. Sem Graph (não há token fora do SPFx), sem escrita.
 *
 * O gerenciamento é todo no `bind`: busca REST, filtro enquanto digita
 * (funções puras), seleção única, detalhes (nome, descrição, proprietário,
 * contagem), membros e Exportar CSV (Blob UTF-8 com BOM; campos entre
 * aspas; `"` duplicada; valores que começam com =, +, - ou @ recebem
 * prefixo `'` contra injeção de fórmula). Tudo é abortado na limpeza.
 */

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}

/* ---------- normalização de busca ---------- */

/* Remove acentos (NFD + strip diacríticos) e caixa, para o campo de busca
 * não diferenciar maiúsculas nem acentos. */
export function normalizeSearch(value = '') {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

/* Filtra grupos pelo nome: sem diferenciar maiúsculas nem acentos. */
export function filterGroupsClientSide(groups, query) {
  const term = normalizeSearch(query);
  const list = Array.isArray(groups) ? groups : [];
  if (!term) return list;
  return list.filter((group) => group && normalizeSearch(group.title).includes(term));
}

/* ---------- mapeamento REST ---------- */
/* Resposta: { value: [{Id, Title, Description, OwnerTitle}] } */
export function mapGroupsPayload(payload) {
  const value = payload && Array.isArray(payload.value) ? payload.value : [];
  return value.map((item) => ({
    id: Number(item?.Id),
    title: String(item?.Title ?? '').trim(),
    description: String(item?.Description ?? '').trim(),
    owner: String(item?.OwnerTitle ?? '').trim()
  })).filter((group) => Number.isInteger(group.id) && group.id > 0 && group.title);
}

/* Resposta: { value: [{Id, Title, Email, PrincipalType}] } */
export function mapUsersPayload(payload) {
  const value = payload && Array.isArray(payload.value) ? payload.value : [];
  return value.map((item) => ({
    id: Number(item?.Id),
    name: String(item?.Title ?? '').trim(),
    email: String(item?.Email ?? '').trim(),
    principalType: Number(item?.PrincipalType ?? 0)
  }));
}

/* ---------- CSV (função pura) ---------- */

/* Escapa uma célula CSV: campo entre aspas, `"` duplicada, e valores que
 * começam com =, +, - ou @ recebem prefixo `'` (anti formula-injection). */
export function csvCell(value = '') {
  const raw = String(value ?? '');
  const guarded = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${guarded.replace(/"/g, '""')}"`;
}

/* Linhas: cabeçalho Nome;E-mail + um membro por linha. O texto devolvido
 * é o CORPO do CSV; o Blob com BOM é montado no `bind`. */
export function buildMembersCsv(members) {
  const list = Array.isArray(members) ? members : [];
  const lines = [`${csvCell('Nome')};${csvCell('E-mail')}`];
  for (const member of list) {
    lines.push(`${csvCell(member?.name ?? '')};${csvCell(member?.email ?? '')}`);
  }
  return lines.join('\r\n');
}

export function csvFileName(groupTitle = '') {
  const clean = String(groupTitle ?? '').trim().replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, '-');
  return `membros-${clean || 'grupo'}.csv`;
}

/* ---------- render/bind ---------- */

export function renderGroupViewer(context = {}) {
  const settings = context.settings ?? {};
  const title = String(settings.title ?? '').trim();
  const description = String(settings.description ?? '').trim();
  const titleMarkup = title ? `<h2 class="mod-mj-group-viewer__title">${escapeHtml(title)}</h2>` : '';
  const descriptionMarkup = description ? `<p class="mod-mj-group-viewer__description">${escapeHtml(description)}</p>` : '';
  return `<section class="mod-mj-group-viewer" data-mj-module="mod_mj_group_viewer">
  ${titleMarkup}${descriptionMarkup}
  <div class="mod-mj-group-viewer__content" data-role="content">
    <p class="mod-mj-group-viewer__loading" role="status">Carregando…</p>
  </div>
</section>`;
}

function fetchJson(url, signal) {
  return fetch(url, {
    headers: { Accept: 'application/json;odata=nometadata' },
    credentials: 'same-origin',
    signal
  }).then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  });
}

function errorHtml() {
  return '<p class="mod-mj-group-viewer__error">Não foi possível carregar os grupos do site agora.</p>';
}

/* Pinta a lista de resultados da busca (radio de seleção única). */
export function groupsResultsHtml(groups, selectedId) {
  if (!groups.length) return '<p class="mod-mj-group-viewer__no-results">Nenhum grupo encontrado.</p>';
  const rows = groups.map((group) => {
    const checked = group.id === selectedId ? ' checked' : '';
    return `<li class="mod-mj-group-viewer__group-row">
  <label class="mod-mj-group-viewer__group-label">
    <input type="radio" name="mod-mj-group-viewer-group" value="${group.id}"${checked} />
    <span class="mod-mj-group-viewer__group-name">${escapeHtml(group.title)}</span>
  </label>
</li>`;
  }).join('');
  return `<ul class="mod-mj-group-viewer__groups">${rows}</ul>`;
}

/* Filtra membros por nome OU e-mail: sem diferenciar maiúsculas nem
 * acentos (o mesmo filtro da busca de grupos — o ListView do original
 * tinha "Search Members..."). */
export function filterMembers(members, query) {
  const term = normalizeSearch(query);
  const list = Array.isArray(members) ? members : [];
  if (!term) return list;
  return list.filter((member) => member && (normalizeSearch(member.name).includes(term) || normalizeSearch(member.email).includes(term)));
}

/* Tabela de membros (função pura) — usada na seleção e no recarregamento. */
export function membersTableHtml(members) {
  const rows = (Array.isArray(members) ? members : []).map((member) => `<tr class="mod-mj-group-viewer__member-row">
  <td class="mod-mj-group-viewer__member-name">${escapeHtml(member.name)}</td>
  <td class="mod-mj-group-viewer__member-email">${escapeHtml(member.email)}</td>
</tr>`).join('');
  return `<table class="mod-mj-group-viewer__members-table">
  <thead><tr><th scope="col">Nome</th><th scope="col">E-mail</th></tr></thead>
  <tbody>${rows}</tbody>
</table>`;
}

/* Detalhes do grupo escolhido + busca de membros + membros + CSV.
 * Na seleção os membros ainda não foram carregados: a contagem fica em
 * reticências (—) até `loadMembers` preencher, e a tabela de membros
 * começa oculta até o primeiro clique em "Ver membros". */
export function groupDetailsHtml(group, members, options = {}) {
  const loaded = options.membersLoaded === true;
  const membersBox = loaded
    ? membersTableHtml(members)
    : '<p class="mod-mj-group-viewer__hint">Clique em “Ver membros” para carregar a lista.</p>';
  return `<div class="mod-mj-group-viewer__details">
  <h3 class="mod-mj-group-viewer__details-title">Detalhes do grupo — ${escapeHtml(group.title)}</h3>
  <dl class="mod-mj-group-viewer__fields">
    <div class="mod-mj-group-viewer__field"><dt>Descrição</dt><dd>${escapeHtml(group.description || '—')}</dd></div>
    <div class="mod-mj-group-viewer__field"><dt>Proprietário</dt><dd>${escapeHtml(group.owner || '—')}</dd></div>
    <div class="mod-mj-group-viewer__field"><dt>Membros</dt><dd data-role="member-count">${loaded ? members.length : '…'}</dd></div>
  </dl>
  <div class="mod-mj-group-viewer__actions">
    <button type="button" class="mod-mj-group-viewer__button" data-role="view-members">Ver membros</button>
    <button type="button" class="mod-mj-group-viewer__button" data-role="export-csv">Exportar CSV</button>
  </div>
  <input type="search" class="mod-mj-group-viewer__members-filter" data-role="members-filter" placeholder="Filtrar membros por nome ou e-mail…" aria-label="Filtrar membros" autocomplete="off" hidden />
  <div class="mod-mj-group-viewer__members" data-role="members" hidden>
    ${membersBox}
  </div>
</div>`;
}

export function bindGroupViewer(root, context = {}) {
  const webUrl = context.webUrl || '/';
  const cleanups = [];
  if (webUrl === '/') return () => { for (const cleanup of cleanups) cleanup(); };
  const instances = root.querySelectorAll('[data-mj-module="mod_mj_group_viewer"]');
  const base = webUrl.replace(/\/$/, '');
  let instanceIndex = 0;
  for (const element of instances) {
    instanceIndex += 1;
    const searchId = `mod-mj-group-viewer-search-${instanceIndex}`;
    const controller = new AbortController();
    cleanups.push(() => controller.abort());
    const content = element.querySelector('[data-role="content"]');
    const state = { groups: [], query: '', selectedId: null, members: [], membersQuery: '' };

    const paintResults = () => {
      const results = filterGroupsClientSide(state.groups, state.query);
      const resultsBox = element.querySelector('[data-role="results"]');
      if (resultsBox) resultsBox.innerHTML = groupsResultsHtml(results, state.selectedId);
    };

    const loadGroups = () => {
      const url = `${base}/_api/web/sitegroups?$select=${encodeURIComponent('Id,Title,Description,OwnerTitle')}`;
      fetchJson(url, controller.signal).then((payload) => {
        state.groups = mapGroupsPayload(payload);
        if (!content) return;
        content.innerHTML = `
<div class="mod-mj-group-viewer__search">
  <label class="mod-mj-group-viewer__search-label" for="${searchId}">Buscar grupos pelo nome</label>
  <input type="search" class="mod-mj-group-viewer__search-input" id="${searchId}" data-role="search" autocomplete="off" />
</div>
<div class="mod-mj-group-viewer__results" data-role="results"></div>
<div data-role="details"></div>`;
        paintResults();
      }).catch(() => {
        if (controller.signal.aborted) return;
        if (content) content.innerHTML = errorHtml();
      });
    };

    const paintMembers = () => {
      const membersBox = element.querySelector('[data-role="members"]');
      const countBox = element.querySelector('[data-role="member-count"]');
      if (!membersBox) return;
      const shown = filterMembers(state.members, state.membersQuery);
      membersBox.innerHTML = shown.length || !state.membersQuery
        ? membersTableHtml(shown)
        : '<p class="mod-mj-group-viewer__no-results">Nenhum membro encontrado para o filtro.</p>';
      /* a contagem é o TOTAL do grupo (como o header do painel original);
       * o filtro afeta só as linhas da tabela. */
      if (countBox) countBox.textContent = String(state.members.length);
    };

    const loadMembers = (group) => {
      const membersBox = element.querySelector('[data-role="members"]');
      const filterBox = element.querySelector('[data-role="members-filter"]');
      if (!membersBox) return;
      if (!state.members.length) {
        membersBox.innerHTML = '<p class="mod-mj-group-viewer__loading">Carregando…</p>';
        membersBox.hidden = false;
        if (filterBox) filterBox.hidden = true;
      }
      const url = `${base}/_api/web/sitegroups(${group.id})/users?$select=${encodeURIComponent('Id,Title,Email,PrincipalType')}`;
      fetchJson(url, controller.signal).then((payload) => {
        state.members = mapUsersPayload(payload);
        paintMembers();
        membersBox.hidden = false;
        if (filterBox) filterBox.hidden = false;
      }).catch(() => {
        if (controller.signal.aborted) return;
        state.members = [];
        membersBox.innerHTML = '<p class="mod-mj-group-viewer__error">Não foi possível carregar os membros agora.</p>';
        membersBox.hidden = false;
      });
    };

    const onInput = (event) => {
      const target = event.target;
      if (target.matches('[data-role="search"]')) {
        state.query = target.value;
        paintResults();
        return;
      }
      if (target.matches('[data-role="members-filter"]')) {
        state.membersQuery = target.value;
        paintMembers();
      }
    };

    const onClick = (event) => {
      const target = event.target;
      if (target.matches('[data-role="view-members"], [data-role="view-members"] *')) {
        const group = state.groups.find((candidate) => candidate.id === state.selectedId);
        if (group) loadMembers(group);
        return;
      }
      if (target.matches('[data-role="export-csv"], [data-role="export-csv"] *')) {
        const group = state.groups.find((candidate) => candidate.id === state.selectedId);
        if (group) exportCsv(group, state.members);
        return;
      }
      const radio = target.closest('input[name="mod-mj-group-viewer-group"]');
      if (radio) {
        state.selectedId = Number(radio.value);
        state.members = [];
        state.membersQuery = '';
        const group = state.groups.find((candidate) => candidate.id === state.selectedId);
        const detailsBox = element.querySelector('[data-role="details"]');
        if (group && detailsBox) detailsBox.innerHTML = groupDetailsHtml(group, state.members, { membersLoaded: false });
        paintResults();
      }
    };

    const exportCsv = (group, members) => {
      const body = buildMembersCsv(members);
      const blob = new Blob([`\uFEFF${body}`], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = csvFileName(group.title);
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    };

    element.addEventListener('input', onInput);
    element.addEventListener('click', onClick);
    cleanups.push(() => {
      element.removeEventListener('input', onInput);
      element.removeEventListener('click', onClick);
    });
    loadGroups();
  }
  return () => { for (const cleanup of cleanups) cleanup(); };
}

const groupViewerModule = {
  name: 'mod_mj_group_viewer',
  settings: { title: '', description: '' },
  settingsSchema: [
    { name: 'title', type: 'text', label: 'Título próprio da seção (vazio oculta)' },
    { name: 'description', type: 'textarea', label: 'Texto de apoio exibido abaixo do título (vazio oculta)' }
  ],
  render(context = {}) { return renderGroupViewer(context); },
  bind(root, context = {}) { return bindGroupViewer(root, context); }
};

export default groupViewerModule;
