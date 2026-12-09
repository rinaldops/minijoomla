/*
 * Módulo `mod_mj_org_chart` — organograma do usuário atual.
 *
 * Origem (react-modern-organization-chart): cadeia de gerentes acima
 * (ExtendedManagers), usuário atual e subordinados diretos (DirectReports),
 * cada pessoa com nome, cargo, foto e link do perfil. Original usava PnPjs
 * (GetPropertiesFor) + Microsoft Graph para presença — aqui os perfis vêm
 * do SharePoint REST (PeopleManager), sem Graph: presença e o
 * refreshInterval não se aplicam.
 *
 * Acesso: `GetMyProperties` para o usuário atual e `GetPropertiesFor` para
 * cada conta (aspas simples duplicadas, valor codificado). Limite de 50
 * pessoas. Render entrega a raiz com data-* e estado carregando; o `bind`
 * busca, monta a árvore com função pura (`buildTree`) e pinta. Falha ⇒
 * mensagem discreta. Dados pessoais apenas em runtime.
 */

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}

const BLOCKED_URL = /^(?:javascript|data|vbscript|file):/i;

function safeUrl(value = '') {
  const url = String(value ?? '').trim();
  let parsed;
  try { parsed = new URL(url, 'https://minijoomla.invalid'); } catch { return '#'; }
  const protocol = parsed.protocol.toLowerCase();
  if (!url || BLOCKED_URL.test(url) || /[\u0000-\u0020\u007f]/.test(url) || parsed.username || parsed.password || url.startsWith('//') || url.includes('\\') || (!['http:', 'https:', 'mailto:'].includes(protocol) && !url.startsWith('/') && !url.startsWith('#'))) return '#';
  return escapeHtml(url);
}

const MAX_PEOPLE = 50;
const DEFAULT_TITLE = 'Meu organograma';

/* ---------- mapeamento dos perfis ---------- */

/* UserProfileProperties chega como [{Key, Value}] no REST do
 * PeopleManager; plano (chave → valor) para leitura simples. */
export function profileProps(properties) {
  const map = {};
  for (const item of Array.isArray(properties) ? properties : []) {
    if (item && item.Key !== undefined) map[item.Key] = item.Value;
  }
  return map;
}

export function mapProfile(payload, propsMap) {
  const source = payload && typeof payload === 'object' ? payload : {};
  const props = propsMap ?? profileProps(source.UserProfileProperties);
  return {
    account: String(source.AccountName ?? '').trim(),
    displayName: String(source.DisplayName ?? props.DisplayName ?? '').trim(),
    title: String(source.Title ?? props.Title ?? '').trim(),
    email: String(source.Email ?? props.Email ?? props.WorkEmail ?? '').trim(),
    pictureUrl: String(source.PictureUrl ?? props.PictureUrl ?? '').trim(),
    profileUrl: String(source.PersonalUrl ?? source.UserUrl ?? props.PersonalUrl ?? props.Url ?? '').trim(),
    extendedManagers: Array.isArray(source.ExtendedManagers) ? source.ExtendedManagers.map((account) => String(account)) : [],
    directReports: Array.isArray(source.DirectReports) ? source.DirectReports.map((account) => String(account)) : []
  };
}

/* Foto: PictureUrl do perfil, senão userphoto.aspx pelo e-mail/conta. */
export function personPhotoUrl(webUrl, person) {
  if (person.pictureUrl) return safeUrl(person.pictureUrl);
  const account = person.email || person.account;
  if (!account) return '';
  const base = String(webUrl ?? '/').replace(/\/$/, '') || '';
  return `${base}/_layouts/15/userphoto.aspx?size=M&accountname=${encodeURIComponent(account)}`;
}

/* ---------- árvore (função pura) ---------- */

export function buildTree(profile, managerProfiles, reportProfiles) {
  if (!profile || !profile.displayName) return null;
  /* limite total de 50 pessoas: 1 (usuário) + gerentes + subordinados;
   * corta as listas ANTES de o bind gastar requisições individuais. */
  const budgetForManagers = Math.max(0, MAX_PEOPLE - 1 - Math.min(reportProfiles.length, MAX_PEOPLE - 1));
  const managers = (Array.isArray(managerProfiles) ? managerProfiles : [])
    .filter((person) => person && person.displayName)
    .slice(0, budgetForManagers);
  const budgetForReports = Math.max(0, MAX_PEOPLE - 1 - managers.length);
  const reports = (Array.isArray(reportProfiles) ? reportProfiles : [])
    .filter((person) => person && person.displayName)
    .slice(0, budgetForReports);
  return { managers, user: profile, reports, total: 1 + managers.length + reports.length };
}

/* Contas a buscar respeitando o limite (entrada = listas cruas do
 * GetMyProperties; saída = { managers: contas, reports: contas }). */
export function accountsToFetch(extendedManagers, directReports) {
  const managerCount = Math.max(0, Math.min((Array.isArray(extendedManagers) ? extendedManagers.length : 0), MAX_PEOPLE - 1));
  const remaining = MAX_PEOPLE - 1 - managerCount;
  const reportCount = Math.max(0, Math.min((Array.isArray(directReports) ? directReports.length : 0), remaining));
  return {
    managers: (Array.isArray(extendedManagers) ? extendedManagers : []).slice(0, managerCount),
    reports: (Array.isArray(directReports) ? directReports : []).slice(0, reportCount)
  };
}

/* ---------- HTML ---------- */

export function initialsFrom(name) {
  return String(name ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('') || '?';
}

function personBody(person, webUrl) {
  const photoUrl = personPhotoUrl(webUrl, person);
  const photo = photoUrl
    ? `<img class="mod-mj-org-chart__photo" src="${escapeHtml(photoUrl)}" alt="" loading="lazy" />`
    : `<span class="mod-mj-org-chart__photo mod-mj-org-chart__photo--initials" aria-hidden="true">${escapeHtml(initialsFrom(person.displayName))}</span>`;
  return `${photo}
    <span class="mod-mj-org-chart__info">
      <span class="mod-mj-org-chart__name">${escapeHtml(person.displayName)}</span>
      ${person.title ? `<span class="mod-mj-org-chart__job">${escapeHtml(person.title)}</span>` : ''}
    </span>`;
}

function personHtml(person, webUrl, options = {}) {
  const profileHref = person.profileUrl ? safeUrl(person.profileUrl) : '';
  const userClass = `${options.currentUser ? ' mod-mj-org-chart__person--current' : ''}${options.manager ? ' mod-mj-org-chart__person--manager' : ''}`;
  const body = personBody(person, webUrl);
  return profileHref
    ? `<a class="mod-mj-org-chart__person${userClass}" href="${profileHref}" target="_blank" rel="noopener noreferrer">${body}</a>`
    : `<div class="mod-mj-org-chart__person${userClass}">${body}</div>`;
}

export function treeHtml(tree, webUrl) {
  if (!tree) return '';
  const managers = tree.managers.map((person) => personHtml(person, webUrl, { manager: true })).join('');
  const managersMarkup = managers
    ? `<div class="mod-mj-org-chart__chain">${managers}</div>`
    : '';
  const userMarkup = personHtml(tree.user, webUrl, { currentUser: true });
  const reportsHeader = tree.reports.length
    ? `<div class="mod-mj-org-chart__reports-header">Subordinados diretos (${tree.reports.length})</div>`
    : '';
  const reports = tree.reports.map((person) => personHtml(person, webUrl)).join('');
  return `${managersMarkup}
<div class="mod-mj-org-chart__you">${userMarkup}${reportsHeader}</div>
${reports ? `<div class="mod-mj-org-chart__reports">${reports}</div>` : ''}`;
}

/* ---------- render/bind ---------- */

export function renderOrgChart(context = {}) {
  const settings = context.settings ?? {};
  const title = String(settings.title ?? DEFAULT_TITLE).trim();
  const titleMarkup = title ? `<h2 class="mod-mj-org-chart__title">${escapeHtml(title)}</h2>` : '';
  return `<section class="mod-mj-org-chart" data-mj-module="mod_mj_org_chart">
  ${titleMarkup}
  <div class="mod-mj-org-chart__content" data-role="content">
    <p class="mod-mj-org-chart__loading" role="status">Carregando…</p>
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

export function orgChartErrorHtml() {
  return '<p class="mod-mj-org-chart__error">Não foi possível montar seu organograma agora.</p>';
}

export function bindOrgChart(root, context = {}) {
  const webUrl = context.webUrl || '/';
  const cleanups = [];
  if (webUrl === '/') return () => { for (const cleanup of cleanups) cleanup(); };
  const instances = root.querySelectorAll('[data-mj-module="mod_mj_org_chart"]');
  for (const element of instances) {
    const controller = new AbortController();
    cleanups.push(() => controller.abort());
    const base = webUrl.replace(/\/$/, '');
    /* GetMyProperties sem $select: o retorno do PeopleManager inclui
     * coleções (ExtendedManagers/DirectReports/UserProfileProperties)
     * que o OData do SharePoint não deixa selecionar de forma estável. */
    const myUrl = `${base}/_api/SP.UserProfiles.PeopleManager/GetMyProperties`;
    fetchJson(myUrl, controller.signal).then(async (payload) => {
      const profile = mapProfile(payload);
      const accounts = accountsToFetch(profile.extendedManagers, profile.directReports);
      const load = async (accountList) => {
        /* aspas simples duplicadas (convenção do PeopleManager); a conta
         * é codificada como valor do parâmetro @v. Cada payload carrega as
         * próprias UserProfileProperties — NUNCA reutilizamos as do usuário
         * atual (evita exibir o nome/cargo do usuário no card de outra
         * pessoa quando o REST devolve os campos só no array). */
        const requests = accountList.map((account) => {
          const url = `${base}/_api/SP.UserProfiles.PeopleManager/GetPropertiesFor(accountName=@v)?@v='${encodeURIComponent(account).replace(/'/g, "''")}'`;
          return fetchJson(url, controller.signal).then((personPayload) => mapProfile(personPayload));
        });
        return Promise.all(requests);
      };
      const [managers, reports] = await Promise.all([load(accounts.managers), load(accounts.reports)]);
      const tree = buildTree(profile, managers, reports);
      const content = element.querySelector('[data-role="content"]');
      if (!content) return;
      content.innerHTML = tree ? treeHtml(tree, base) : orgChartErrorHtml();
    }).catch((error) => {
      if (controller.signal.aborted) return;
      const content = element.querySelector('[data-role="content"]');
      if (content) content.innerHTML = orgChartErrorHtml();
    });
  }
  return () => { for (const cleanup of cleanups) cleanup(); };
}

const orgChartModule = {
  name: 'mod_mj_org_chart',
  settings: { title: DEFAULT_TITLE },
  settingsSchema: [
    { name: 'title', type: 'text', label: 'Título próprio da seção (vazio oculta)' }
  ],
  render(context = {}) { return renderOrgChart(context); },
  bind(root, context = {}) { return bindOrgChart(root, context); }
};

export default orgChartModule;
