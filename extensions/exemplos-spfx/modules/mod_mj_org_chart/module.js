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
 *
 * Fotos (novidade M4b): "Mostrar fotos" (`showPhotos`, radio 1/0, padrão 1)
 * exibe a foto do perfil do SharePoint pela mesma origem do
 * `mod_mj_birthdays` — `${webUrl}/_layouts/15/userphoto.aspx?size=M&accountname=<e-mail
 * codificado com encodeURIComponent>` (a `PictureUrl` do perfil
 * continua vencendo, quando existe) com `alt` = nome escapado e
 * `loading="lazy"`. Fallback para o avatar de iniciais quando não há
 * e-mail/conta ou quando a imagem falha no carregamento: `onerror` NÃO é
 * inline — o `bind` anexa um listener `error` (captura) no container da
 * instância e o cleanup o remove. Nunca logs de nomes/e-mails.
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

/* Foto: PictureUrl do perfil, senão userphoto.aspx pelo e-mail/conta.
 * Com `showPhotos` desligado (options.showPhotos === false) devolve '' e o
 * card mostra as iniciais. */
export function personPhotoUrl(webUrl, person, options = {}) {
  if (options.showPhotos === false) return '';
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

function personBody(person, webUrl, options = {}) {
  const photoUrl = personPhotoUrl(webUrl, person, options);
  const photo = photoUrl
    ? `<img class="mod-mj-org-chart__photo" src="${escapeHtml(photoUrl)}" alt="${escapeHtml(person.displayName)}" data-role="photo" loading="lazy" />`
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
  const body = personBody(person, webUrl, options);
  return profileHref
    ? `<a class="mod-mj-org-chart__person${userClass}" href="${profileHref}" target="_blank" rel="noopener noreferrer">${body}</a>`
    : `<div class="mod-mj-org-chart__person${userClass}">${body}</div>`;
}

export function treeHtml(tree, webUrl, options = {}) {
  if (!tree) return '';
  const managers = tree.managers.map((person) => personHtml(person, webUrl, { ...options, manager: true })).join('');
  const managersMarkup = managers
    ? `<div class="mod-mj-org-chart__chain">${managers}</div>`
    : '';
  const userMarkup = personHtml(tree.user, webUrl, { ...options, currentUser: true });
  const reportsHeader = tree.reports.length
    ? `<div class="mod-mj-org-chart__reports-header">Subordinados diretos (${tree.reports.length})</div>`
    : '';
  const reports = tree.reports.map((person) => personHtml(person, webUrl, options)).join('');
  return `${managersMarkup}
<div class="mod-mj-org-chart__you">${userMarkup}${reportsHeader}</div>
${reports ? `<div class="mod-mj-org-chart__reports">${reports}</div>` : ''}`;
}

/* Radio do painel (1/0 ⇒ booleano); hosts antigos podem mandar string. */
function isOn(value, defaultWhenMissing = true) {
  if (value === undefined || value === null || value === '') return defaultWhenMissing;
  return value === true || value === 1 || String(value) === '1';
}

/* ---------- render/bind ---------- */

export function renderOrgChart(context = {}) {
  const settings = context.settings ?? {};
  const title = String(settings.title ?? DEFAULT_TITLE).trim();
  const showPhotos = isOn(settings.showPhotos);
  const titleMarkup = title ? `<h2 class="mod-mj-org-chart__title">${escapeHtml(title)}</h2>` : '';
  return `<section class="mod-mj-org-chart" data-mj-module="mod_mj_org_chart" data-show-photos="${showPhotos ? '1' : '0'}">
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

/* Fallback de foto: troca a <img> que falhou pelo avatar de iniciais.
 * `onerror` inline é proibido — o bind anexa este listener ao container
 * da instância em modo captura (cobre todas as <img data-role="photo">) e
 * o cleanup o remove. */
export function photoFallbackHandler() {
  return (event) => {
    const img = event.target;
    if (!img || img.getAttribute('data-role') !== 'photo') return;
    const person = img.closest('.mod-mj-org-chart__person');
    if (!person) return;
    const fallback = person.ownerDocument.createElement('span');
    fallback.className = 'mod-mj-org-chart__photo mod-mj-org-chart__photo--initials';
    fallback.setAttribute('aria-hidden', 'true');
    const name = person.querySelector('.mod-mj-org-chart__name');
    fallback.textContent = initialsFrom(name ? name.textContent : '');
    img.replaceWith(fallback);
  };
}

export function bindOrgChart(root, context = {}) {
  const webUrl = context.webUrl || '/';
  const cleanups = [];
  if (webUrl === '/') return () => { for (const cleanup of cleanups) cleanup(); };
  const instances = root.querySelectorAll('[data-mj-module="mod_mj_org_chart"]');
  for (const element of instances) {
    const controller = new AbortController();
    cleanups.push(() => controller.abort());
    const showPhotos = (element.getAttribute('data-show-photos') ?? '1') !== '0';
    /* Listener de erro delegado no container: cobre todas as <img> de
     * foto da instância (error não borbulha, mas captura em ancestors
     * com { capture: true } funciona). Removido na limpeza. */
    const onPhotoError = photoFallbackHandler();
    element.addEventListener('error', onPhotoError, true);
    cleanups.push(() => element.removeEventListener('error', onPhotoError, true));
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
      content.innerHTML = tree ? treeHtml(tree, base, { showPhotos }) : orgChartErrorHtml();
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
  settings: { title: DEFAULT_TITLE, showPhotos: true },
  settingsSchema: [
    { name: 'title', type: 'text', label: 'Título próprio da seção (vazio oculta)' },
    { name: 'showPhotos', type: 'boolean', label: 'Mostrar fotos' }
  ],
  render(context = {}) { return renderOrgChart(context); },
  bind(root, context = {}) { return bindOrgChart(root, context); }
};

export default orgChartModule;
