import type en from '../en/harnesses.js';
import type { Catalog } from '../../types.js';

const ptBR: Catalog<typeof en> = {
  category: {
    personal: 'Agentes de IA',
    automation: 'Automação',
    app: 'APP com SDK de IA',
    coding: 'Assistente de código',
  },
  platformOther: 'Outro',
  key: {
    revealAria: 'Mostrar chave de API',
    hideAria: 'Ocultar chave de API',
    revealInCodeAria: 'Mostrar chave de API no código',
    hideInCodeAria: 'Ocultar chave de API no código',
    reveal: 'Mostrar chave',
    hide: 'Ocultar chave',
    revealShort: 'Mostrar',
    hideShort: 'Ocultar',
  },
  deleted: 'Harness "{{ name }}" excluído',
  workspace: {
    title: 'Meus harnesses',
    metaDescription:
      'Veja e gerencie todos os seus harnesses. Acompanhe uso, requisições e custos.',
    subtitle: 'Veja e gerencie todos os harnesses conectados',
    layout: 'Layout da lista de harnesses',
    gridView: 'Visualização em grade',
    tableView: 'Visualização em tabela',
    connect: 'Conectar harness',
    colHarness: 'Harness',
    colRequests: 'Requisições',
    colTokens: 'Tokens',
    colCost: 'Custo',
    colLastActive: 'Última atividade',
    emptyTitle: 'Nenhum harness ainda',
    emptyBody:
      'Conecte um harness ou um app de IA para assumir o controle do roteamento e dos custos.',
    connectFirst: 'Conectar seu primeiro harness',
    duplicate: 'Duplicar',
    actionsFor: 'Ações de {{ name }}',
    deleteTitle: 'Excluir {{ name }}',
    deleteBody:
      'Isso exclui para sempre o harness {{ name }} e todos os dados dele. Essa ação não pode ser desfeita.',
    deleteConfirm: 'Para confirmar, digite {{ name }} abaixo',
    deleteButton: 'Excluir harness',
  },
  detail: {
    back: '← Harnesses',
    overview: 'Visão geral',
    routing: 'Roteamento',
    models: 'Modelos',
    providers: 'Provedores',
    limits: 'Limites',
    settings: 'Configurações',
    triggers: 'Triggers',
    connection: 'Conexão',
    keys: 'Chaves de API',
  },
  settings: {
    pageTitle: 'Configurações de {{ name }}',
    metaDescription: 'Configure {{ name }}.',
    intro: 'Renomeie o harness e altere o tipo',
    readOnly:
      'Você tem acesso somente leitura. Leitores não podem alterar as configurações do harness.',
    nameTitle: 'Nome do harness',
    nameDesc: 'O nome de exibição deste harness em todo o painel.',
    typeTitle: 'Tipo de harness',
    notSet: 'Não definido',
    change: 'Alterar',
    errorMessage: 'Ocorreu um erro.',
    apiKeyTitle: 'Chave de API',
    apiKeyLabel: 'Chave de API do harness',
    apiKeyDesc:
      'Esta chave autentica as requisições do seu harness ao Thinker. Rotacionar gera uma chave nova e invalida a atual na hora.',
    rotating: 'Rotacionando...',
    rotate: 'Rotacionar chave',
    rotated: 'Chave de API rotacionada',
    setupTitle: 'Configuração',
    keyLoadError:
      'Não foi possível carregar sua chave de API. Use {{ rotate }} acima para gerar uma nova.',
    dangerTitle: 'Zona de perigo',
    deleteTitle: 'Excluir este harness',
    deleteDesc:
      'Exclui para sempre este harness, a chave de API dele e todas as mensagens e análises. Essa ação não pode ser desfeita.',
    deleteButton: 'Excluir harness',
    deleteModalTitle: 'Excluir {{ name }}',
    deleteModalBody:
      'Isso exclui para sempre o harness {{ name }} e todos os dados dele. Essa ação não pode ser desfeita.',
    deleteModalConfirm: 'Para confirmar, digite {{ name }} na caixa abaixo',
    deleteModalButton: 'Excluir este harness',
    changeTypeTitle: 'Alterar tipo de harness',
    changeTypeDesc: 'Escolha o novo tipo e a plataforma deste harness.',
  },
  keys: {
    pageTitle: 'Chaves de API de {{ name }}',
    intro:
      'Chaves que autenticam este harness. Cada chave pode ser restrita aos IPs de origem de listas de prefixos IP escolhidas.',
  },
  connection: {
    pageTitle: 'Conexão de {{ name }}',
    keyLabel: 'Chave de API',
    intro:
      'Como apontar este harness para o Thinker: a configuração sugerida para o tipo dele e exemplos de código prontos para copiar.',
    setupTitle: 'Configuração sugerida',
    sdkTitle: 'Exemplos de código por SDK',
    sdkDesc:
      'Chame o gateway a partir do seu próprio código. Escolha o SDK e o modelo que o exemplo envia.',
  },
  recording: {
    title: 'Logs',
    enable: 'Ativar logs',
    desc: 'Registra o conteúdo completo de cada requisição e de cada tentativa, para você ver o que o seu agente envia. Os logs ficam na página Requisições, dentro de cada requisição, e permanecem no seu próprio banco de dados.',
    enabledToast: 'Logs ativados',
    disabledToast: 'Logs desativados',
  },
  compaction: {
    title: 'Compactação de conversas',
    label: 'Modelo do resumo',
    desc: 'O modelo que escreve o resumo quando um cliente pede ao gateway para compactar uma conversa (compactação remota do Codex, /v1/responses/compact). Deixe vazio para usar o modelo da própria requisição.',
    placeholder: 'O mesmo da requisição',
    save: 'Salvar',
    savedToast: 'Modelo do resumo salvo',
  },
  modelsTab: {
    title: 'Modelos de {{ name }}',
    intro:
      'Os modelos que este harness lista em GET /v1/models, na mesma ordem. Envie qualquer um destes ids no campo "model".',
    listing: 'Listagem: {{ mode }}.',
    changeListing: 'Alterar em Configurações',
    count: '{{ n }} modelos',
    countOne: '1 modelo',
    search: 'Filtrar modelos',
    colModel: 'Modelo',
    colType: 'Tipo',
    colProvider: 'Provedor',
    colContext: 'Contexto',
    colInput: 'Entrada /1M',
    colOutput: 'Saída /1M',
    colDetails: 'Detalhes',
    kindAuto: 'Auto',
    kindVirtual: 'Virtual',
    kindModel: 'Modelo',
    autoDetails: 'Roteia cada requisição pelo roteamento deste harness (aba Roteamento).',
    primary: 'Principal: {{ model }}',
    noPrimary: 'Sem modelo principal',
    fallbacks: '{{ n }} fallbacks',
    fallbacksOne: '1 fallback',
    continueOnDefault: 'continua no auto',
    stream: 'stream',
    reasoning: 'raciocínio',
    code: 'código',
    varies: 'Varia',
    loadFailed: 'Não foi possível carregar a lista de modelos',
    empty: 'Nenhum modelo corresponde ao filtro.',
  },
  modelListing: {
    title: 'Listagem de modelos',
    label: 'Modelos em /v1/models',
    closed: 'Fechada',
    restricted: 'Restrita',
    open: 'Aberta',
    closedDesc: 'Lista só o auto e os modelos virtuais.',
    restrictedDesc:
      'Lista o auto, os modelos virtuais e os modelos ligados a eles por roteamento e fallback.',
    openDesc: 'Lista todos os modelos disponíveis (padrão).',
    savedToast: 'Listagem de modelos atualizada',
  },
  hostedTools: {
    title: 'Ferramentas hospedadas',
    label: 'Quando a rota não as executa',
    drop: 'Remover e avisar',
    strict: 'Recusar (400)',
    dropDesc:
      'Remove as ferramentas que só o provedor original executa, como busca na web e execução de código, e as lista no cabeçalho x-thinker-dropped-tools (padrão).',
    strictDesc:
      'Usa só rotas que executam as ferramentas da requisição e responde HTTP 400 quando não há nenhuma.',
    savedToast: 'Política de ferramentas hospedadas atualizada',
  },
  claudeCode: {
    title: 'Configurações do Claude Code',
    desc: 'Um managed-settings.json entregue a toda sessão que entrou neste harness com /login. O Thinker já define o modelo como auto e a janela de contexto real; o que você escrever aqui prevalece, e null remove uma chave.',
    invalid: 'Isto não é um objeto JSON.',
    savedToast: 'Configurações do Claude Code atualizadas',
  },
  help: {
    title: 'Ajuda e suporte',
    metaDescription: 'Ajuda com o Thinker: documentação e rastreador de issues.',
    subtitle: 'Dúvidas, bugs ou ideias? O Thinker é open source e acompanhado no GitHub',
    docsTitle: 'Documentação',
    docsDesc: 'Guias de instalação, configuração e provedores.',
    openDocs: 'Abrir documentação',
    issuesTitle: 'Issues',
    issuesDesc:
      'Relate um bug ou faça uma pergunta no GitHub. Não inclua chaves, tokens nem logs de requisições.',
    openIssues: 'Abrir issues',
  },
  cli: {
    metaDescription:
      'Instale a CLI thinker e gerencie harnesses, provedores, roteamento e logs de requisições pelo terminal.',
    subtitle:
      'Tudo o que o painel faz, a partir de um terminal, de um script ou de um agente de código',
    installTitle: '1. Instalar',
    installDesc:
      'A CLI vem no repositório do Thinker. Instale a partir de um checkout da versão que corresponde a esta instância; o comando é {{ command }}.',
    signInTitle: '2. Entrar',
    signInDesc:
      'Isso abre o navegador, você aprova e a CLI guarda um token para este host. O token nunca passa pela URL.',
    driveTitle: '3. Usar',
    documentation: 'Documentação',
    driveDesc:
      'Crie um harness, conecte um provedor, defina uma rota e comprove que funciona com uma requisição real.',
  },
  mcp: {
    title: 'Servidor MCP',
    metaDescription:
      'Conecte Claude, Cursor, Codex e outros clientes MCP a esta instalação do Thinker via OAuth.',
    subtitle:
      'Gerencie harnesses, provedores, roteamento e o log de requisições de qualquer cliente MCP',
    unavailableTitle: 'Indisponível nesta instalação',
    unavailableDesc:
      'O servidor MCP exige que esta instalação seja acessível por HTTPS, porque os clientes MCP se autorizam contra uma URL de recurso HTTPS. Ele está desligado aqui, porque {{ authUrl }} é um endereço HTTP simples ou porque {{ flag }} está definido. O painel, o gateway e a CLI não são afetados.',
    endpointTitle: 'Seu endpoint',
    endpointDesc:
      'Aponte qualquer cliente MCP para cá. Ele entra com OAuth: a primeira conexão abre uma tela de consentimento no navegador e guarda um token revogável de curta duração.',
    connectTitle: 'Conecte seu cliente',
    clientTabs: 'Cliente MCP',
    modeTitle: 'Somente leitura ou leitura e escrita',
    toolList: 'Lista completa de ferramentas',
    modeDesc:
      'A tela de consentimento pergunta qual você quer. Uma conexão somente leitura nem vê as ferramentas de escrita: pode olhar, mas não mexer.',
  },
  typeSelect: {
    aria: 'Tipo de harness: {{ type }}',
    select: 'Selecionar',
  },
  add: {
    title: 'Conectar harness',
    desc: 'Dê um nome ao harness para acompanhar o uso de LLM, os custos e as mensagens em tempo real.',
    type: 'Tipo',
    name: 'Nome do harness',
    namePlaceholder: 'ex.: meu-harness',
    nameHint: 'Letras minúsculas, números e hífen (a-z, 0-9, -), como um nome de DNS.',
    nameInvalid: 'O nome não pode começar nem terminar com hífen.',
    settings: 'Configurações',
    enableLogs: 'Ativar logs',
    logsHint:
      'Veja exatamente o que o seu agente envia em cada tentativa e depure mais rápido. Os logs ficam no seu próprio banco de dados.',
    tabHarness: 'Harness',
    tabSettings: 'Configurações',
  },
  retention: {
    control: 'Controle de retenção',
    daysLabel: 'Dias de retenção',
    label: 'Retenção de logs',
    hint: 'Por quanto tempo as requisições mantêm os logs (corpos, cabeçalhos, parâmetros). Tokens, custos e status são mantidos.',
    global: 'Global',
    custom: 'Personalizada',
    days: (n: number) => `${n} dia${n === 1 ? '' : 's'}`,
    savedToast: 'Retenção de logs salva',
  },
  duplicateModal: {
    title: 'Duplicar "{{ name }}"',
    desc: 'Cria um harness novo com os mesmos provedores, roteamento e configuração de níveis. Uma chave de API nova é gerada. A telemetria e o histórico de requisições ficam com o original.',
    newName: 'Nome do novo harness',
    copyPlaceholder: '{{ name }}-copia',
    copied: 'O que é copiado',
    providers: (n: number) =>
      `${n === 1 ? 'credencial' : 'credenciais'} de provedor (chaves de API criptografadas e assinaturas)`,
    tiers: (n: number) => (n === 1 ? 'ajuste de nível' : 'ajustes de nível'),
    notCopied: 'O que não é copiado',
    requests: 'Requisições',
    logs: 'Logs',
    notificationRules: 'Regras de notificação',
    submit: 'Duplicar harness',
    done: '"{{ source }}" duplicado como "{{ target }}"',
  },
  setupModal: {
    title: 'Configurar harness: {{ name }}',
    desc: 'Conecte o seu harness ao Thinker para começar a rotear requisições.',
    keyErrorTitle: 'Não foi possível carregar a chave de API',
    keyErrorMessage: 'Não foi possível buscar a chave de API do seu harness. Tente de novo.',
  },
  setupStep: {
    connectNamed: 'Conecte o seu harness {{ name }} ao Thinker',
    connectTool: 'Conecte o {{ name }} ao Thinker',
    connectDefault: 'Conecte o seu harness ao Thinker',
    pointAt: 'Aponte o seu harness para o endpoint do Thinker usando o modelo {{ model }}',
    method: 'Método de configuração',
    agents: 'Agentes',
    toolkits: 'Toolkits',
    framework: 'Framework de agente',
  },
  guides: {
    claudeSettings:
      'Adicione este bloco em {{ file }}. Toda execução do {{ cmd }} passará pelo Thinker com {{ auto }}.',
    claudeContext:
      'O Claude Code assume uma janela de contexto de 1M para {{ auto }}, então {{ field }} declara a menor janela entre as rotas dele. Copie de novo depois de mudar as rotas.',
    access: 'Como ele entra',
    accessKey: 'Chave de API',
    accessLogin: 'Login no navegador',
    claudeLogin:
      'Adicione este bloco em {{ file }}, execute {{ cmd }} no Claude Code e aprove o login no navegador. Nenhuma chave é copiada, e as configurações deste harness chegam à sessão.',
    claudeLoginNetwork:
      'O Claude Code só aceita este login quando o gateway está nesta máquina ou em um endereço de rede privada. Para um gateway na internet pública, use a chave de API.',
    codexLogin:
      'Adicione este bloco ao seu {{ file }} global, abra o {{ cmd }}: na primeira mensagem ele pede a aprovação do login no navegador.',
    codexConfig:
      'Adicione este bloco ao seu {{ file }} global. O Codex CLI e o Desktop leem esse arquivo. Reinicie o Codex depois de salvar.',
    codexExport:
      'Exporte a sua chave do Thinker e abra o Codex CLI no mesmo terminal. No Desktop, deixe essa variável disponível no ambiente que abre o app e depois feche e reabra o Codex por completo. Um export em outro terminal não atualiza um app já aberto.',
    craft:
      'No Craft, adicione uma conexão por chave de API com um endpoint personalizado compatível com OpenAI. Defina a URL base como {{ url }} {{ copy }}, use o modelo {{ auto }} e cole esta chave de API:',
    nanobot:
      'Edite {{ file }} atualizando primeiro os valores existentes de {{ defaults }} e depois adicione o bloco de provedor {{ custom }} abaixo.',
    openCode: 'Adicione este bloco ao seu {{ file }} global.',
    configMethod: 'Método de configuração',
    detailLevel: 'Nível de detalhe',
    detailSimple: 'Simples',
    detailDetailed: 'Detalhada',
    detailedNote:
      'Limites, entrada de imagem e níveis de esforço de raciocínio são os que o Thinker publica para cada modelo agora, a partir das rotas por trás dele. Copie de novo depois de mudar as rotas de um modelo virtual.',
    openCodeDetailed:
      'Cada nível de esforço vira uma variante do modelo: escolha com {{ variant }} e o OpenCode manda o nível em {{ effort }}. Sem essa lista o OpenCode oferece low, medium e high para todo modelo.',
    deepSeekNativeEffort:
      'A rota nativa tem um único ajuste de esforço para todos os modelos ({{ field }}), então nenhum nível é listado aqui. O Thinker ajusta o nível à rota que atende cada requisição.',
    configValues: 'Valores de configuração',
    hermesIntro:
      'Aponte o Hermes para o endpoint do Thinker para rotear requisições entre vários modelos.',
    hermesFileTab: 'Arquivo de configuração',
    hermesOpen: 'Abra o arquivo de configuração do Hermes:',
    hermesAdd: 'Adicione a seção {{ section }} a seguir no seu {{ file }}:',
    wizard:
      'Rode o assistente de configuração e escolha {{ option }} quando for perguntado. Depois informe os valores a seguir:',
    n8nIntro:
      'No n8n, adicione o node nativo OpenAI Chat Model ao seu AI Agent ou Basic LLM Chain. Crie uma credencial OpenAI, cole os valores abaixo (a Base URL aponta para o Thinker) e defina o modelo do node como {{ auto }}.',
    n8nReference: 'Referência:',
    n8nDocs: 'documentação da credencial OpenAI do n8n',
    n8nValues: 'Valores da credencial do n8n',
    openClawIntro:
      'Registre o Thinker na configuração do OpenClaw para rotear cada requisição ao melhor provedor usando o modelo {{ model }}',
    openClawCliTab: 'Configuração pela CLI',
    openClawCli: 'Defina a configuração do provedor e o modelo padrão direto por comandos da CLI.',
    contextHint:
      'O {{ name }} não lê a lista de modelos do Thinker, então {{ field }} fica em {{ value }}, um padrão seguro. Aumente para a menor janela de contexto por trás do modelo, mostrada na aba Modelos do harness.',
    craftLimits:
      'O Craft registra modelos de endpoint personalizado com contexto de 131072 tokens, saída de 8192 tokens (que também limita o resumo da compactação) e sem imagens. Ajuste a saída máxima e o suporte a imagens da conexão e, para um contexto maior, edite a conexão em {{ file }}:',
    n8nResponses:
      'A versão 1.3 do node liga {{ option }} por padrão e chama {{ path }}. Desligue a opção quando os seus provedores não tiverem a API Responses: o node passa a mandar Chat Completions, que o Thinker repassa sem tradução. As ferramentas nativas de busca na web, busca em arquivos e interpretador de código só funcionam em provedores que servem Responses de forma nativa.',
    claudeApp:
      'No Claude Desktop, abra Help > Troubleshooting > Enable Developer Mode, depois Developer > Configure Third-Party Inference e escolha o provedor de inferência {{ provider }}. Preencha estes valores:',
    claudeAppModels:
      'A descoberta de modelos só mostra ids de modelos Claude, então {{ auto }} e os seus modelos virtuais precisam estar em {{ key }}. {{ behaves }} dá a eles os controles de Effort e a janela de contexto desse modelo Claude. As mesmas chaves valem no JSON de configuração ou num perfil MDM:',
    claudeAppRestart:
      'Clique em Apply Changes e depois feche e reabra o Claude Desktop. A URL base vai sem {{ v1 }}: o app acrescenta {{ path }} sozinho.',
    copilotCli:
      'Salve isto em {{ file }} (a chave fica em texto puro) e abra o Copilot CLI com {{ cmd }}.',
    pi: 'Salve isto em {{ file }} e escolha o modelo com {{ cmd }}. {{ compat }} faz o Pi mandar o id da sessão, que agrupa cada conversa no Thinker.',
    piReasoning:
      'Defina {{ reasoning }} como {{ yes }} só quando todas as rotas por trás do modelo fizerem raciocínio (o Pi passa a mandar {{ effort }}) e tire {{ image }} quando alguma rota não tiver visão.',
    deepSeekIntro:
      'O DeepSeek Harness chega ao Thinker de dois jeitos: a rota nativa fala Anthropic Messages e manda o id da sessão; a rota Custom model API fala Chat Completions.',
    deepSeekNativeTab: 'Rota nativa',
    deepSeekPiTab: 'Custom model API',
    deepSeekNative:
      'Adicione esta entrada de plugin em {{ file }} (o perfil da Web UI é {{ profile }}). O dsh acrescenta {{ path }} à URL base e não lista modelos de uma URL base personalizada, então {{ auto }} e os seus modelos virtuais ficam declarados aqui.',
    deepSeekPi:
      'Settings > Models > Custom model API no dsh grava este provedor; você também pode adicioná-lo em {{ file }}. A URL base mantém o {{ v1 }}.',
    deepSeekKey: 'Depois exporte a sua chave do Thinker no ambiente que inicia o dsh:',
    openWebUI:
      'No Open WebUI, abra Admin Settings > Connections > OpenAI API e adicione uma conexão com estes valores. Deixe Model IDs vazio: o Open WebUI lista {{ auto }} e os seus modelos virtuais a partir de {{ models }}.',
    openWebUIDocker:
      'Quando o Open WebUI roda em Docker e o Thinker no host, troque {{ localhost }} por {{ docker }} na URL.',
    openWebUISession:
      'O cabeçalho {{ header }} dá a cada chat uma sessão própria no Thinker (cache de prompt e momentum de roteamento). O Thinker também lê {{ chatId }} quando o Open WebUI roda com {{ env }}.',
    openWebUITask:
      'Dica: defina um {{ task }} mais barato para que títulos, tags e sugestões de continuação não usem o modelo do chat.',
    nod: 'No Nod, abra Settings > Models > Add connection > OpenAI-compatible e preencha estes valores. O Nod lista {{ auto }} e os seus modelos virtuais a partir de {{ models }}; depois de mudar modelos no Thinker, adicione o mesmo endereço de novo para recarregar a lista.',
    nodEnv: 'Numa instalação pelo fonte ou self-host, a mesma conexão vai no {{ file }} do Nod:',
    nodDocker:
      'Quando o Nod roda em Docker e o Thinker no host, troque {{ localhost }} por {{ docker }}. Use o endereço final: o Nod recusa redirecionamentos.',
    nodLimits:
      'O Nod não envia id de sessão, então todas as conversas dele ficam numa sessão só no Thinker. Ele também trata todo modelo desta conexão como só texto (capturas de tela e imagens não chegam ao modelo) e não mostra preço.',
    chatwoot:
      'No Chatwoot, abra Super Admin > Settings > Captain e preencha estes valores. O endpoint vai sem {{ v1 }}: o Chatwoot acrescenta esse sufixo, então um endpoint terminado em {{ v1 }} chama {{ double }} e falha.',
    chatwootExtras:
      'Os embeddings e a transcrição de áudio do Captain usam o mesmo endpoint e passam pelo Thinker; defina o Embedding Model como um modelo que os seus provedores servem.',
    langflow:
      'O Langflow bloqueia hosts privados e HTTP sem TLS até serem liberados. Adicione isto ao ambiente do servidor do Langflow e reinicie-o (hostname, IP ou CIDR; sem esquema e sem porta):',
    langflowProvider:
      'Depois abra Settings > Model Providers > OpenAI Compatible, preencha estes valores e habilite os modelos descobertos ({{ auto }} e os seus modelos virtuais). O Langflow num contêiner alcança um Thinker no host por {{ docker }}.',
    zapier:
      'Os apps de IA do Zapier não aceitam URL base personalizada, então chame o Thinker por uma ação Webhooks by Zapier com o evento Custom Request. Os Zaps rodam na nuvem do Zapier: a URL precisa ser pública (HTTPS), não {{ localhost }}.',
    zapierBody:
      'Use isto como dados da requisição. Deixe {{ stream }} desligado: o Zapier não lê respostas em stream e encerra uma ação depois de 30 segundos, então escolha um modelo rápido. A resposta fica em {{ path }}.',
    zapierSession:
      'Opcional: adicione um cabeçalho {{ header }} com um nome para o Zap, para agrupar as chamadas dele numa sessão.',
    values: 'Valores para preencher',
  },
  snippets: {
    toolkitTabs: 'SDK / toolkit',
    language: 'Linguagem',
    openaiApi: 'API da OpenAI',
    model: 'Modelo',
    connectionDetails: 'Dados de conexão',
    baseUrl: 'URL base',
    apiKey: 'Chave de API',
    header: 'Header',
  },
};

export default ptBR;
