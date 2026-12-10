/*
 * Gera `src/libraries/minijoomla/icons/icons.js` a partir do pacote oficial
 * `@fluentui/svg-icons` (Fluent UI System Icons, MIT, Microsoft): variante
 * *regular*, 24px. Curadoria: ICON_CATALOG abaixo (nome + rótulo pt-BR +
 * palavras-chave de busca). O script NÃO vendoriza o pacote npm — ele lê os
 * SVGs de um tarball obtido com `npm pack @fluentui/svg-icons` (registro
 * oficial, sem espelho alternativo) e devolve o módulo ES com um caminho `d`
 * por ícone.
 *
 * Uso:
 *   npm pack @fluentui/svg-icons   # registry corporativo JFrog
 *   cd tmp/icons-src && tar -xzf fluentui-svg-icons-<versão>.tgz
 *   node scripts/generate-icons-library.js --package tmp/icons-src/package
 *
 * Executar de novo só quando a curadoria (ICON_CATALOG) mudar. O módulo
 * gerado é versionado; o tarball é insumo temporário (tmp/, sem commit).
 * Licença MIT registrada em docs/licenses/fluentui-system-icons-MIT.txt e
 * docs/THIRD-PARTY-NOTICES.md.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/*
 * Curadoria (~200 ícones úteis em intranet). `label`/`keywords` alimentam a
 * busca por nome/rótulo pt-BR do seletor. Toda entrada precisa existir no
 * pacote como `icons/<name>_24_regular.svg`; nomes ausentes falham o script
 * (nunca silenciam).
 */
export const ICON_CATALOG = [
  { name: 'document', label: 'Documento', keywords: 'arquivo texto pagina' },
  { name: 'document_pdf', label: 'Documento PDF', keywords: 'pdf arquivo' },
  { name: 'document_table', label: 'Documento com tabela', keywords: 'planilha tabela arquivo' },
  { name: 'document_copy', label: 'Documentos copiados', keywords: 'arquivos copia' },
  { name: 'document_edit', label: 'Documento em edição', keywords: 'editar arquivo' },
  { name: 'folder', label: 'Pasta', keywords: 'diretorio pasta' },
  { name: 'folder_open', label: 'Pasta aberta', keywords: 'diretorio pasta' },
  { name: 'folder_add', label: 'Pasta com adição', keywords: 'nova pasta diretorio' },
  { name: 'archive', label: 'Arquivo morto', keywords: 'arquivo caixa historico' },
  { name: 'note', label: 'Nota', keywords: 'lembrete anotacao' },
  { name: 'notebook', label: 'Caderno', keywords: 'anotacoes caderno' },
  { name: 'clipboard', label: 'Prancheta', keywords: 'prancheta notas' },
  { name: 'clipboard_checkmark', label: 'Prancheta concluída', keywords: 'prancheta tarefa ok' },
  { name: 'clipboard_paste', label: 'Colar', keywords: 'colar prancheta' },
  { name: 'task_list_ltr', label: 'Lista de tarefas', keywords: 'tarefas checklist afazer' },
  { name: 'book', label: 'Livro', keywords: 'leitura livro manual' },
  { name: 'book_open', label: 'Livro aberto', keywords: 'leitura livro' },
  { name: 'reading_list', label: 'Lista de leitura', keywords: 'leitura lista' },
  { name: 'hat_graduation', label: 'Formatura', keywords: 'graduacao academia estudo' },
  { name: 'link', label: 'Link', keywords: 'endereco ligacao url' },
  { name: 'link_square', label: 'Link quadrado', keywords: 'endereco ligacao' },
  { name: 'attach', label: 'Clipe de anexo', keywords: 'anexo clipe' },
  { name: 'share', label: 'Compartilhar', keywords: 'compartilhar dividir' },
  { name: 'share_ios', label: 'Compartilhamento', keywords: 'compartilhar' },
  { name: 'open', label: 'Abrir em nova janela', keywords: 'abrir externo' },
  { name: 'qr_code', label: 'Código QR', keywords: 'qr codigo' },
  { name: 'barcode_scanner', label: 'Leitor de código de barras', keywords: 'codigo barras scanner' },
  { name: 'calendar', label: 'Calendário', keywords: 'agenda data calendario' },
  { name: 'calendar_3_day', label: 'Calendário de 3 dias', keywords: 'agenda data' },
  { name: 'calendar_date', label: 'Data no calendário', keywords: 'agenda dia data' },
  { name: 'calendar_agenda', label: 'Agenda', keywords: 'agenda compromissos' },
  { name: 'clock', label: 'Relógio', keywords: 'hora tempo relogio' },
  { name: 'clock_alarm', label: 'Alarme', keywords: 'alerta hora despertador' },
  { name: 'timer', label: 'Cronômetro', keywords: 'tempo timer' },
  { name: 'hourglass', label: 'Ampulheta', keywords: 'tempo espera' },
  { name: 'history', label: 'Histórico', keywords: 'historico passado' },
  { name: 'people', label: 'Pessoas', keywords: 'equipe grupo pessoas' },
  { name: 'people_team', label: 'Equipe', keywords: 'equipe grupo time' },
  { name: 'people_community', label: 'Comunidade', keywords: 'comunidade grupo' },
  { name: 'person', label: 'Pessoa', keywords: 'pessoa usuario' },
  { name: 'person_accounts', label: 'Conta de pessoa', keywords: 'conta usuario perfil' },
  { name: 'person_feedback', label: 'Feedback de pessoa', keywords: 'avaliacao feedback opiniao' },
  { name: 'person_support', label: 'Suporte', keywords: 'ajuda atendimento suporte' },
  { name: 'person_star', label: 'Pessoa destaque', keywords: 'pessoa estrela' },
  { name: 'contact_card_group', label: 'Contatos', keywords: 'contatos agenda pessoas' },
  { name: 'people_audience', label: 'Audiência', keywords: 'audiencia publico plateia' },
  { name: 'handshake', label: 'Aperto de mãos', keywords: 'parceria acordo maos' },
  { name: 'mail', label: 'E-mail', keywords: 'correio email mensagem' },
  { name: 'mail_read', label: 'E-mail lido', keywords: 'correio email lido' },
  { name: 'mail_inbox', label: 'Caixa de entrada', keywords: 'entrada correio email' },
  { name: 'send', label: 'Enviar', keywords: 'enviar mensagem' },
  { name: 'chat', label: 'Bate-papo', keywords: 'chat conversa mensagem' },
  { name: 'chat_multiple', label: 'Bate-papos', keywords: 'chat conversas' },
  { name: 'comment', label: 'Comentário', keywords: 'comentario mensagem' },
  { name: 'call', label: 'Telefone', keywords: 'chamada ligacao telefone' },
  { name: 'phone', label: 'Telefone celular', keywords: 'celular telefone' },
  { name: 'phone_chat', label: 'Telefone com bate-papo', keywords: 'celular mensagem' },
  { name: 'home', label: 'Casa / Início', keywords: 'casa home inicio' },
  { name: 'building', label: 'Prédio', keywords: 'predio sede' },
  { name: 'building_skyscraper', label: 'Arranha-céu', keywords: 'arranha-ceu predio' },
  { name: 'building_government', label: 'Prédio público', keywords: 'governo publico orgao' },
  { name: 'building_bank', label: 'Banco', keywords: 'banco financeiro' },
  { name: 'building_factory', label: 'Fábrica', keywords: 'fabrica industria' },
  { name: 'globe', label: 'Globo', keywords: 'global internet mundo' },
  { name: 'map', label: 'Mapa', keywords: 'mapa' },
  { name: 'location', label: 'Localização', keywords: 'local mapa ponto' },
  { name: 'pin', label: 'Marcar local', keywords: 'marcacao pino alfinete' },
  { name: 'compass_northwest', label: 'Bússola', keywords: 'bussola direcao' },
  { name: 'settings', label: 'Configurações', keywords: 'ajustes configuracoes engrenagem' },
  { name: 'options', label: 'Opções', keywords: 'opcoes ajustes' },
  { name: 'wrench', label: 'Ferramenta', keywords: 'chave ferramenta manutencao' },
  { name: 'wrench_screwdriver', label: 'Ferramentas', keywords: 'chaves ferramentas manutencao' },
  { name: 'toolbox', label: 'Caixa de ferramentas', keywords: 'caixa ferramentas manutencao' },
  { name: 'chart_multiple', label: 'Gráficos', keywords: 'graficos indicadores' },
  { name: 'gauge', label: 'Painel de indicadores', keywords: 'indicador medidor painel' },
  { name: 'poll', label: 'Enquete', keywords: 'enquete pesquisa votacao' },
  { name: 'table', label: 'Tabela', keywords: 'tabela dados' },
  { name: 'data_treemap', label: 'Mapa de dados', keywords: 'dados mapa' },
  { name: 'warning', label: 'Alerta', keywords: 'alerta atencao aviso' },
  { name: 'info', label: 'Informação', keywords: 'informacao' },
  { name: 'question_circle', label: 'Ajuda', keywords: 'ajuda duvida pergunta' },
  { name: 'search', label: 'Busca', keywords: 'busca lupa pesquisar' },
  { name: 'arrow_download', label: 'Baixar', keywords: 'baixar download' },
  { name: 'arrow_upload', label: 'Enviar arquivo', keywords: 'upload carregar enviar' },
  { name: 'star', label: 'Estrela', keywords: 'estrela favorito' },
  { name: 'heart', label: 'Coração', keywords: 'coracao curtir favorito' },
  { name: 'cart', label: 'Carrinho', keywords: 'carrinho compras' },
  { name: 'shield', label: 'Segurança', keywords: 'escudo seguranca' },
  { name: 'shield_checkmark', label: 'Segurança verificada', keywords: 'escudo ok seguranca' },
  { name: 'lock_closed', label: 'Cadeado fechado', keywords: 'cadeado bloqueio senha' },
  { name: 'key', label: 'Chave', keywords: 'chave senha acesso' },
  { name: 'eye', label: 'Visualizar', keywords: 'olhar ver visualizar' },
  { name: 'fingerprint', label: 'Biometria', keywords: 'biometria digital identificacao' },
  { name: 'arrow_right', label: 'Seta à direita', keywords: 'direita seta' },
  { name: 'arrow_up', label: 'Seta para cima', keywords: 'cima seta' },
  { name: 'arrow_down', label: 'Seta para baixo', keywords: 'baixo seta' },
  { name: 'arrow_left', label: 'Seta à esquerda', keywords: 'esquerda seta' },
  { name: 'chevron_up', label: 'Divisa acima', keywords: 'cima seta simples' },
  { name: 'chevron_down', label: 'Divisa abaixo', keywords: 'baixo seta simples' },
  { name: 'chevron_left', label: 'Divisa à esquerda', keywords: 'esquerda seta simples' },
  { name: 'chevron_right', label: 'Divisa à direita', keywords: 'direita seta simples' },
  { name: 'play', label: 'Reproduzir', keywords: 'midia play reproduzir' },
  { name: 'image', label: 'Imagem', keywords: 'foto imagem' },
  { name: 'image_multiple', label: 'Imagens', keywords: 'fotos galeria imagens' },
  { name: 'video', label: 'Vídeo', keywords: 'midia video' },
  { name: 'video_clip', label: 'Clipe de vídeo', keywords: 'clipe video' },
  { name: 'filmstrip', label: 'Tira de filme', keywords: 'cinema filme' },
  { name: 'camera', label: 'Câmera', keywords: 'camera foto' },
  { name: 'print', label: 'Imprimir', keywords: 'impressao imprimir' },
  { name: 'news', label: 'Notícias', keywords: 'jornal noticias' },
  { name: 'megaphone', label: 'Megafone', keywords: 'aviso divulgacao megafone' },
  { name: 'trophy', label: 'Troféu', keywords: 'premio trofeu vitoria' },
  { name: 'medal', label: 'Medalha', keywords: 'medalha premio' },
  { name: 'ribbon', label: 'Fita de premiação', keywords: 'fita premio' },
  { name: 'certificate', label: 'Certificado', keywords: 'certificado diploma' },
  { name: 'sparkle', label: 'Brilho', keywords: 'brilho destaque novo' },
  { name: 'lightbulb', label: 'Ideia', keywords: 'ideia lampada' },
  { name: 'lightbulb_filament', label: 'Lâmpada acesa', keywords: 'ideia lampada luz' },
  { name: 'brain_circuit', label: 'Cérebro', keywords: 'cerebro ideia inteligencia' },
  { name: 'target', label: 'Alvo', keywords: 'alvo meta objetivo' },
  { name: 'flag', label: 'Sinalizar', keywords: 'bandeira marco sinalizar' },
  { name: 'bookmark', label: 'Marcador', keywords: 'favorito marcador salvar' },
  { name: 'vehicle_truck', label: 'Caminhão de carga', keywords: 'caminhao carga transporte' },
  { name: 'airplane', label: 'Avião', keywords: 'aviao voo' },
  { name: 'vehicle_car', label: 'Carro', keywords: 'automovel carro' },
  { name: 'gas_pump', label: 'Bomba de combustível', keywords: 'bomba combustivel fuel gasolina' },
  { name: 'gas', label: 'Gás', keywords: 'gas petrolifero' },
  { name: 'flash', label: 'Energia', keywords: 'energia relampago eletricidade' },
  { name: 'battery_charge', label: 'Bateria carregando', keywords: 'bateria carga energia' },
  { name: 'power', label: 'Energia elétrica', keywords: 'energia ligar power' },
  { name: 'plug_connected', label: 'Tomada conectada', keywords: 'conexao tomada' },
  { name: 'pipeline', label: 'Dutos', keywords: 'dutos oleo pipeline' },
  { name: 'engine', label: 'Motor', keywords: 'engine maquina motor' },
  { name: 'leaf_one', label: 'Folha', keywords: 'folha meio ambiente sustentabilidade' },
  { name: 'tree_deciduous', label: 'Árvore', keywords: 'arvore natureza' },
  { name: 'weather_sunny', label: 'Sol', keywords: 'sol tempo' },
  { name: 'weather_cloudy', label: 'Nublado', keywords: 'nublado tempo' },
  { name: 'weather_rain', label: 'Chuva', keywords: 'chuva tempo' },
  { name: 'cloud', label: 'Nuvem', keywords: 'nuvem' },
  { name: 'temperature', label: 'Temperatura', keywords: 'clima temperatura termometro' },
  { name: 'beaker', label: 'Laboratório', keywords: 'experimento laboratorio quimica' },
  { name: 'math_formula', label: 'Fórmula', keywords: 'calculo formula matematica' },
  { name: 'calculator', label: 'Calculadora', keywords: 'calculadora calculo' },
  { name: 'scales', label: 'Balança', keywords: 'balanca equilibrio justica' },
  { name: 'money', label: 'Dinheiro', keywords: 'dinheiro financeiro' },
  { name: 'wallet', label: 'Carteira', keywords: 'carteira financeiro' },
  { name: 'savings', label: 'Cofrinho', keywords: 'economia poupanca cofrinho' },
  { name: 'receipt', label: 'Recibo', keywords: 'nota recibo' },
  { name: 'tag_multiple', label: 'Etiquetas', keywords: 'etiquetas marcadores' },
  { name: 'tag', label: 'Etiqueta', keywords: 'etiqueta marcador' },
  { name: 'box', label: 'Caixa', keywords: 'caixa pacote' },
  { name: 'box_multiple', label: 'Caixas', keywords: 'caixas pacotes' },
  { name: 'backpack', label: 'Mochila', keywords: 'mochila' },
  { name: 'briefcase', label: 'Maleta de trabalho', keywords: 'maleta trabalho' },
  { name: 'gift', label: 'Presente', keywords: 'presente' },
  { name: 'checkbox_checked', label: 'Caixa marcada', keywords: 'marcado ok opcao' },
  { name: 'checkmark', label: 'Certo', keywords: 'certo concluido ok' },
  { name: 'add', label: 'Adicionar', keywords: 'adicionar mais novo' },
  { name: 'subtract', label: 'Remover', keywords: 'menos remover subtrair' },
  { name: 'dismiss', label: 'Fechar', keywords: 'dispensar fechar x' },
  { name: 'delete', label: 'Excluir', keywords: 'apagar excluir lixo' },
  { name: 'edit', label: 'Editar', keywords: 'editar escrever' },
  { name: 'copy', label: 'Copiar', keywords: 'copiar duplicar' },
  { name: 'arrow_sort', label: 'Ordenar', keywords: 'ordenar organizar sort' },
  { name: 'filter', label: 'Filtrar', keywords: 'filtro funil' },
  { name: 'grid', label: 'Grade', keywords: 'grade blocos' },
  { name: 'list', label: 'Lista', keywords: 'lista listagem' },
  { name: 'form', label: 'Formulário', keywords: 'formulario' },
  { name: 'form_new', label: 'Formulário novo', keywords: 'formulario novo' },
  { name: 'sign_out', label: 'Sair', keywords: 'encerrar sair' },
  { name: 'shapes', label: 'Formas', keywords: 'formas geometria' },
  { name: 'circle', label: 'Círculo', keywords: 'circulo' },
  { name: 'square_multiple', label: 'Quadrados', keywords: 'quadrados tiles' },
  { name: 'color_fill', label: 'Preencher cor', keywords: 'cor pintar preencher' },
  { name: 'paint_brush', label: 'Pincel', keywords: 'desenho pincel' },
  { name: 'text_description', label: 'Descrição', keywords: 'descricao texto' },
  { name: 'text_quote', label: 'Citação', keywords: 'citacao frase' },
  { name: 'laptop', label: 'Notebook', keywords: 'laptop notebook portatil' },
  { name: 'desktop', label: 'Computador de mesa', keywords: 'computador desktop monitor' },
  { name: 'keyboard', label: 'Teclado', keywords: 'teclado' },
  { name: 'headphones', label: 'Fones de ouvido', keywords: 'fone ouvido headphones' },
  { name: 'speaker_0', label: 'Alto-falante', keywords: 'alto-falante audio som' },
  { name: 'mic', label: 'Microfone', keywords: 'audio microfone' },
  { name: 'slide_layout', label: 'Slide', keywords: 'apresentacao slide' },
  { name: 'whiteboard', label: 'Quadro branco', keywords: 'quadro branco' },
  { name: 'board', label: 'Quadro', keywords: 'quadro kanban' },
  { name: 'wifi_1', label: 'Wi-Fi', keywords: 'internet rede wi-fi wireless' },
  { name: 'server', label: 'Servidor', keywords: 'servidor' },
  { name: 'database', label: 'Banco de dados', keywords: 'banco dados database' },
  { name: 'branch', label: 'Ramificação', keywords: 'branch ramo ramificacao' },
  { name: 'flowchart', label: 'Fluxograma', keywords: 'fluxo fluxograma processo' },
  { name: 'code', label: 'Código', keywords: 'codigo programar' },
  { name: 'bug', label: 'Erro de código', keywords: 'bug defeito erro' },
  { name: 'apps_list', label: 'Aplicativos em lista', keywords: 'aplicativos lista apps' },
  { name: 'apps', label: 'Aplicativos', keywords: 'aplicativos apps' }
];

function iconPaths(packageRoot, name) {
  const file = join(packageRoot, 'icons', `${name}_24_regular.svg`);
  if (!existsSync(file)) throw new Error(`Ícone ausente no pacote: ${name}_24_regular.svg`);
  const text = readFileSync(file, 'utf8');
  const paths = [...text.matchAll(/<path\b[^>]*\bd="([^"]+)"[^>]*\/?>/g)].map((match) => match[1]);
  if (!paths.length) throw new Error(`SVG sem path d: ${name}`);
  return paths;
}

export function generateIconsLibrary(packageRoot) {
  const seen = new Set();
  const duplicates = [];
  const entries = ICON_CATALOG.map((entry) => {
    if (seen.has(entry.name)) duplicates.push(entry.name);
    seen.add(entry.name);
    return { name: entry.name, label: entry.label, keywords: entry.keywords, paths: iconPaths(packageRoot, entry.name) };
  });
  if (duplicates.length) throw new Error(`Ícones duplicados na curadoria: ${duplicates.join(', ')}`);
  const lines = [
    '/*',
    ' * GERADO por scripts/generate-icons-library.js a partir de',
    ' * @fluentui/svg-icons (Fluent UI System Icons) — variante regular, 24px.',
    ' * © Microsoft Corporation, licença MIT. Nunca edite à mão: mude a',
    ' * curadoria (ICON_CATALOG no script) e gere de novo.',
    ' */',
    "export const ICONS_VERSION = '1.1.348';",
    '',
    '// { name, label pt-BR, keywords de busca, paths: um ou mais `d` do SVG }.',
    `export const ICONS = Object.freeze([`,
    ...entries.map((entry) => `  Object.freeze({ name: ${JSON.stringify(entry.name)}, label: ${JSON.stringify(entry.label)}, keywords: ${JSON.stringify(entry.keywords)}, paths: Object.freeze([${entry.paths.map((path) => JSON.stringify(path)).join(', ')}]) }),`),
    ']);',
    ''
  ];
  return lines.join('\n');
}

function main(args) {
  const packageRoot = args[args.indexOf('--package') + 1];
  if (!packageRoot || !existsSync(packageRoot)) throw new Error('Uso: node scripts/generate-icons-library.js --package <pasta extraída do tarball npm pack>');
  const manifest = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
  if (manifest.name !== '@fluentui/svg-icons') throw new Error(`Pacote inesperado: ${manifest.name} (use apenas @fluentui/svg-icons do registro npm oficial)`);
  const iconsDirectory = join(PROJECT, 'src/libraries/minijoomla/icons');
  mkdirSync(iconsDirectory, { recursive: true });
  const moduleFile = join(iconsDirectory, 'icons.js');
  const generated = generateIconsLibrary(packageRoot);
  // Preserve an existing generated file when only the tarball path changes.
  if (existsSync(moduleFile) && readFileSync(moduleFile, 'utf8') === generated) {
    console.log(`icons.js já está atualizado (${ICON_CATALOG.length} ícones).`);
    return;
  }
  writeFileSync(moduleFile, generated);
  console.log(`Gerado ${moduleFile} com ${ICON_CATALOG.length} ícones (@fluentui/svg-icons ${manifest.version}).`);
  void readdirSync;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(`generate-icons-library: ${error.message}`); process.exitCode = 1; }
}
