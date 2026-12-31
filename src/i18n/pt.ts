// Portuguese. Brazilian Portuguese, the largest audience, kept plain enough to
// read naturally in Portugal and Africa too.
import type { Dict, ToolCopy, ToolName } from "./en";

export const dict: Dict = {
  meta: {
    homeTitle: "Baixar vídeos grátis online: MP4 e MP3 de qualquer link",
    homeDescription:
      "Baixe vídeos do TikTok, Instagram, Facebook, YouTube e mais de 1000 sites pelo celular, sem aplicativo e sem cadastro. Salve em MP4 HD ou MP3, grátis.",
    ogTitle: "{site}: baixador de vídeos grátis online",
    ogDescription:
      "Cole um link e salve vídeo ou áudio do TikTok, Instagram, Facebook, X e mais de 1000 sites. Grátis, em HD e sem cadastro.",
    twitterDescription:
      "Cole um link e salve vídeo ou áudio do TikTok, Instagram, Facebook, X e mais de 1000 sites.",
    appName: "{site}, baixador de vídeos",
    appDescription:
      "Baixador de vídeos online e grátis para TikTok, Instagram, Facebook, YouTube, X e mais de 1000 sites. Baixe um vídeo pelo link em MP4 ou MP3.",
    ogLocale: "pt_BR",
  },
  nav: {
    tiktok: "TikTok",
    instagram: "Instagram",
    facebook: "Facebook",
    youtube: "YouTube",
    mp3: "Conversor MP3",
    extension: "Extensão",
    stickers: "Figurinhas com áudio",
    blog: "Blog",
    openMenu: "Abrir menu",
    closeMenu: "Fechar menu",
    theme: "Alternar modo escuro",
    language: "Idioma",
  },
  home: {
    h1Line1: "Baixador de vídeos",
    h1Line2: "grátis e online",
    lead: "Cole o link de um vídeo do TikTok, Instagram, Facebook, YouTube, X ou de qualquer um dos mais de 1000 sites compatíveis e baixe em MP4 ou MP3. Grátis, em HD e sem cadastro. Funciona no navegador do celular, sem instalar aplicativo.",
    aboutHeading: "Baixe vídeos a partir de um link, de qualquer rede social",
    about1:
      "O {site} é um baixador de vídeos online e gratuito que funciona com mais de 1000 sites. Cole um link público do TikTok, Instagram, Facebook, YouTube, X, Pinterest, Reddit, LinkedIn, Vimeo, SoundCloud ou de uma plataforma menor. O site é detectado sozinho, então não há menu para escolher. Todas as qualidades disponíveis aparecem em uma lista, de arquivos SD pequenos até Full HD e, quando o original oferece, 4K. Os arquivos são salvos como MP4 comuns, que tocam em qualquer aparelho, sem precisar de outro programa.",
    about2Before:
      "Se você só precisa do áudio, cada página daqui também serve para baixar MP3. Abra a aba Áudio e escolha MP3, de 64 a 320 kbps, ou M4A para manter o som original. As pessoas usam isso para salvar sons do TikTok, músicas do YouTube, podcasts e áudios de Reels. Também existe um ",
    about2Link: "conversor de vídeo para MP3",
    about2After: " para ir direto do link ao áudio.",
    about3Before:
      "Tudo funciona no navegador, no iPhone, Android, Windows e Mac, sem login e sem cadastro. Baixe apenas conteúdo que seja seu ou que você tenha permissão para usar. Nossos ",
    about3Link: "Termos de Serviço",
    about3After: " explicam as regras.",
  },
  platforms: {
    heading: "Funciona com mais de 1000 sites",
    intro:
      "Você nunca precisa escolher uma plataforma. Cole o link e o PasteAndSave descobre de qual site ele veio e mostra as opções de qualidade. Estes são os mais usados.",
    more: "Snapchat, Twitch, Bluesky, Tumblr, Bandcamp, Mixcloud, Rumble, Imgur, VK e Bilibili também funcionam, junto com muitos sites menores.",
    seeAll: "Ver a lista completa de sites compatíveis",
  },
  how: {
    heading: "Como funciona",
    steps: [
      {
        title: "Copie o link",
        body: "Abra a publicação, o reel ou o vídeo no app ou no navegador e copie o link de compartilhamento.",
      },
      {
        title: "Cole acima",
        body: "Coloque o link na caixa no topo desta página e toque em Baixar.",
      },
      {
        title: "Escolha a qualidade",
        body: "O PasteAndSave mostra todas as resoluções disponíveis. Escolha uma e salve o arquivo.",
      },
    ],
  },
  faq: {
    heading: "Perguntas frequentes",
    items: [
      {
        q: "É grátis?",
        a: "Sim. Cole um link, escolha a qualidade e salve o arquivo. Você não precisa de conta, e nada é adicionado ao seu vídeo.",
      },
      {
        q: "Posso baixar publicações privadas?",
        a: "Não. O PasteAndSave só consegue acessar conteúdo público, o mesmo que você veria em um navegador sem fazer login.",
      },
      {
        q: "Quais sites são compatíveis?",
        a: "Mais de 1000 sites funcionam aqui, entre eles Instagram, TikTok, Facebook, X, YouTube, Pinterest, Reddit, Vimeo, SoundCloud e Twitch. O site é detectado pelo link que você cola.",
      },
      {
        q: "O que eu posso baixar?",
        a: "Conteúdo seu, conteúdo que você tem permissão para usar e material com licença para reutilização. Respeite as pessoas que fazem os vídeos.",
      },
      {
        q: "Como baixo um vídeo a partir de um link?",
        a: "Copie o link de compartilhamento do site ou do app, cole na caixa no topo desta página e toque em Baixar. Todas as qualidades disponíveis aparecem em uma lista, normalmente em menos de um minuto.",
      },
      {
        q: "Posso converter um link de vídeo direto para MP3?",
        a: "Sim. Depois de colar o link, abra a aba Áudio em vez de escolher uma qualidade de vídeo. Só a faixa de áudio é baixada.",
      },
      {
        q: "Como salvar o vídeo na galeria do celular?",
        a: "No Android, o vídeo vai para a pasta de downloads e aparece na galeria em poucos segundos, inclusive nos celulares Samsung. No iPhone, o Safari salva no app Arquivos: abra o vídeo, toque em compartilhar e escolha Salvar Vídeo para mandar para o app Fotos.",
      },
      {
        q: "Tem extensão para baixar vídeos no navegador?",
        a: "Tem. A extensão do PasteAndSave para Chrome e Firefox coloca um botão de download nos vídeos enquanto você navega, então você nem precisa copiar o link. Ela fica na página Extensão, no menu do site.",
      },
    ],
  },
  bookmarklet: {
    heading: "Baixe de qualquer página com um clique",
    body: "Arraste este botão para a sua barra de favoritos. Depois, em qualquer vídeo ou publicação, clique nele para abrir o {site} com o link já carregado. Sem copiar e colar.",
    button: "Salvar com {site}",
    shareNote: "Você também pode compartilhar um link pronto para baixar:",
  },
  footer: {
    about:
      "Um baixador de vídeos online e gratuito que funciona com mais de 1000 sites. Cole um link, escolha a qualidade e salve o arquivo.",
    downloaders: "Baixadores",
    moreTools: "Mais ferramentas",
    extension: "Extensão para navegador",
    terms: "Termos de Serviço",
    privacy: "Política de Privacidade",
    disclaimer:
      "O PasteAndSave é uma ferramenta independente e não tem ligação com nenhuma das plataformas que suporta. Baixe apenas conteúdo que você tem direito de usar.",
    geo: "Geolocalização IP por DB-IP",
  },
  ads: {
    label: "Publicidade",
  },
  tool: {
    why: "Por que usar o {site}?",
    howTo: "Como usar o {name}",
    faqHeading: "Perguntas frequentes",
    others: "Outros baixadores grátis",
  },
  downloader: {
    placeholder: "Cole aqui o link do seu vídeo",
    inputLabel: "Cole a URL do vídeo",
    clear: "Apagar o link",
    clearTitle: "Apagar",
    paste: "Colar",
    download: "Baixar",
    lookingUp: "Buscando...",
    reading: "Lendo o link, aguarde um momento.",
    video: "Vídeo",
    audio: "Áudio",
    save: "Salvar",
    starting: "Iniciando…",
    downloading: "Baixando {n}%",
    converting: "Convertendo…",
    noFormats: "Nenhum formato para baixar foi encontrado neste link.",
    videosCount: "{n} vídeos",
    showingFirst: " (mostrando os primeiros {n})",
    pickOne: "escolha um para baixar",
    emptyLink: "Primeiro cole o link de um vídeo.",
    notALink: "Isso não parece um link. Copie o endereço completo no seu navegador e cole aqui.",
    notHttp: "Só é possível baixar links da web que começam com http ou https.",
    noHost: "Falta o nome do site nesse link. Confira e tente de novo.",
    tooSlow: "O link demorou demais para ser lido. O site pode estar ocupado agora, tente de novo.",
    offline: "Não foi possível falar com o servidor. Confira sua conexão e tente de novo.",
    genericError: "Algo deu errado. Tente de novo.",
    playlistError: "Não foi possível ler essa playlist.",
    startFailed: "Não foi possível começar.",
    jobFailed: "Algo deu errado com o download. Tente de novo.",
    serverUnreachable: "Não foi possível falar com o servidor.",
    photo: "Foto",
    image: "Imagem",
    lyrics: "Letra",
    copyLyrics: "Copiar a letra",
    copied: "Copiada",
    saveLyrics: "Salvar como texto",
    style: "Estilo",
  },
  errors: {
    UNSUPPORTED_SITE: "Esse link não é de um site do qual conseguimos baixar.",
    SHARE_LINK_DEAD:
      "Esse link compartilhado não leva mais a nenhum vídeo. Se ele ainda abre para você, copie o link da barra de endereço e cole aqui.",
    RELAY_DOWN: "Os downloads deste site estão indisponíveis por um momento. Todo o resto continua funcionando.",
    SITE_UNAVAILABLE_HERE: "Não conseguimos baixar desse site daqui. Todo o resto continua funcionando.",
    AGE_CHECK_REGION:
      "Este site pede que visitantes do país do nosso servidor comprovem a idade, então ele não nos entrega o vídeo. Os outros sites continuam funcionando.",
    AGE_CHECK_COUNTRY: "Este site pede que visitantes do seu país comprovem a idade, então não conseguimos buscar o vídeo para você.",
    DRM_PROTECTED: "Este vídeo tem proteção contra cópia, então não pode ser baixado.",
    SITE_NOT_SUPPORTED: "Downloads deste site não são suportados.",
    MEDIA_REMOVED: "Este vídeo foi removido ou não está mais disponível.",
    NO_FORMATS: "Não há vídeo nesse link. Pode ser uma foto, um story ou uma publicação só com texto.",
    LOGIN_REQUIRED: "É preciso fazer login para assistir, então não dá para baixar aqui.",
    LOGIN_ONLY: "Este vídeo só pode ser assistido com login, ou foi retirado do ar, então não dá para baixar aqui.",
    EMBED_ONLY:
      "O dono deste vídeo só deixa ele tocar no próprio site. Cole o endereço da página onde você assistiu.",
    AGE_RESTRICTED: "Este vídeo tem restrição de idade e pede login, então não temos acesso a ele.",
    PRIVATE: "É privado, então não pode ser baixado.",
    GEO_BLOCKED: "Este vídeo está bloqueado na região do nosso servidor, então não temos acesso a ele.",
    LIVE_NOW: "Esta transmissão ao vivo ainda está no ar. Quando ela terminar e o YouTube guardar a gravação, cole o link de novo.",
    NOT_STARTED: "Este vídeo ainda não começou. Cole o link de novo depois que ele for exibido.",
    MEMBERS_ONLY: "Só membros pagantes do YouTube ou deste canal podem assistir a este vídeo, então não dá para baixar aqui.",
    LINK_CUT_SHORT: "Este link foi cortado ao ser copiado. Copie o link inteiro e cole de novo.",
    UPSTREAM_BLOCKED: "Este site está recusando o nosso servidor agora. Espere um minuto e tente de novo.",
    EXTRACTOR_TIMEOUT: "Demorou demais e o tempo acabou. Tente de novo.",
    NOT_MEDIA: "Este link é um documento, não um vídeo, áudio ou foto, então não há nada para salvar.",
    BUSY: "Estamos processando muitos links agora. Tente de novo daqui a pouco.",
    TOO_MANY: "Muitas solicitações. Vá com um pouco mais de calma.",
    UNKNOWN: "Não foi possível ler esse link. Ele pode ser privado, bloqueado na sua região, ou o site mudou alguma coisa.",
    SUNO_AUDIO_LOCKED: "O Suno bloqueia o áudio das músicas no próprio app, então o MP3 e o vídeo não podem ser salvos aqui. Você pode salvar a capa e a letra.",
    PLAYLIST_NOT_SUPPORTED: "Isso é uma playlist. Cole o link de uma música dela.",
    UPSTREAM_ERROR: "Esse site não respondeu agora. Tente de novo em um minuto.",
  },
  review: {
    title: "Como foi?",
    body: "Seu download começou. Se tiver um minuto, conte aos outros o que achou do PasteAndSave no Trustpilot. Boa ou ruim, toda avaliação ajuda.",
    write: "Escrever uma avaliação",
    notNow: "Agora não",
  },
};

export const toolNames: Record<string, ToolName> = {
  "tiktok-video-downloader": { navLabel: "TikTok", h1: "Baixar vídeos do TikTok" },
  "instagram-video-downloader": { navLabel: "Instagram", h1: "Baixar vídeos do Instagram" },
  "instagram-reels-downloader": { navLabel: "Reels", h1: "Baixar Reels do Instagram" },
  "facebook-video-downloader": { navLabel: "Facebook", h1: "Baixar vídeos do Facebook" },
  "facebook-reels-downloader": { navLabel: "FB Reels", h1: "Baixar Reels do Facebook" },
  "youtube-video-downloader": { navLabel: "YouTube", h1: "Baixar vídeos do YouTube" },
  "youtube-to-mp3": { navLabel: "YouTube MP3", h1: "Conversor de YouTube para MP3" },
  "video-to-mp3-converter": { navLabel: "Conversor MP3", h1: "Conversor de vídeo para MP3" },
  "twitter-video-downloader": { navLabel: "X / Twitter", h1: "Baixar vídeos do Twitter (X)" },
  "pinterest-video-downloader": { navLabel: "Pinterest", h1: "Baixar vídeos do Pinterest" },
  "reddit-video-downloader": { navLabel: "Reddit", h1: "Baixar vídeos do Reddit" },
  "linkedin-video-downloader": { navLabel: "LinkedIn", h1: "Baixar vídeos do LinkedIn" },
  "youtube-shorts-downloader": { navLabel: "YouTube Shorts", h1: "Baixar Shorts do YouTube" },
  "tiktok-mp3-downloader": { navLabel: "TikTok MP3", h1: "Baixar MP3 do TikTok" },
  "vimeo-video-downloader": { navLabel: "Vimeo", h1: "Baixar vídeos do Vimeo" },
  "dailymotion-video-downloader": { navLabel: "Dailymotion", h1: "Baixar vídeos do Dailymotion" },
  "soundcloud-mp3-downloader": { navLabel: "SoundCloud", h1: "Baixar MP3 do SoundCloud" },
  "sunodownloader": { navLabel: "Suno", h1: "Baixar do Suno AI" },
};

export const tools: Record<string, ToolCopy> = {
  "tiktok-video-downloader": {
    navLabel: "TikTok",
    h1: "Baixar vídeos do TikTok",
    title: "Baixar vídeos do TikTok sem marca d'água, grátis",
    description:
      "Baixe vídeos do TikTok sem marca d'água, grátis. Cole um link e salve em MP4 HD ou converta o TikTok para MP3. Sem login, sem app e sem cadastro.",
    keywords: [
      "baixar video do tiktok",
      "baixar tiktok",
      "tiktok sem marca d'agua",
      "baixar tiktok sem marca d'agua",
      "salvar video do tiktok",
      "tiktok para mp3",
      "baixar audio do tiktok",
      "baixar tiktok em hd",
      "tirar marca d'agua do tiktok",
      "baixar fotos do tiktok",
    ],
    tagline:
      "Salve qualquer vídeo público do TikTok em HD, sem marca d'água no arquivo. Funciona no seu navegador e você nunca precisa fazer login.",
    answer:
      "Cole aqui o link de um vídeo do TikTok e ele é salvo como um MP4 comum, sem marca d'água. Se quiser só o som, abra a aba Áudio e escolha MP3. Funciona no navegador do celular ou do computador, sem aplicativo e sem criar conta.",
    placeholder: "Cole aqui o link de um vídeo do TikTok",
    features: [
      {
        title: "Sem marca d'água",
        body: "O vídeo salvo fica limpo. Você não vai ver o logo do TikTok nem o nome de usuário por cima do arquivo.",
      },
      {
        title: "Qualidade MP4 HD",
        body: "Você recebe a melhor qualidade que o TikTok oferece para aquele vídeo, salva como um MP4 comum.",
      },
      {
        title: "TikTok para MP3",
        body: "Se você só precisa do som, baixe a faixa de áudio como MP3.",
      },
      {
        title: "Grátis",
        body: "Sem limites e sem conta. Abra a página, cole o link e baixe.",
      },
    ],
    stepsHeading: "Como baixar um vídeo do TikTok",
    steps: [
      { title: "Copie o link", body: "Abra o TikTok, toque em Compartilhar no vídeo e depois em Copiar link." },
      { title: "Cole aqui", body: "Volte para esta página, cole o link na caixa e toque em Baixar." },
      { title: "Salve o arquivo", body: "Escolha MP4 ou MP3. O arquivo vai para a sua pasta de downloads." },
    ],
    deviceNote:
      "O baixador funciona no navegador, então funciona igual no iPhone, Android, Windows e Mac. Não há nada para instalar.",
    faqs: [
      {
        q: "Como baixo um vídeo do TikTok sem marca d'água?",
        a: "Copie o link do vídeo no app do TikTok em Compartilhar e depois Copiar link. Cole na caixa acima e escolha uma opção MP4. O arquivo salvo não tem a marca d'água do TikTok.",
      },
      {
        q: "Este baixador de TikTok é grátis?",
        a: "Sim, é grátis e sem limite de downloads. Você não precisa de conta nem de app.",
      },
      {
        q: "Posso baixar vídeos do TikTok no iPhone?",
        a: "Abra esta página no Safari, cole o link e baixe. O vídeo vai para o app Arquivos no iOS 13 ou mais recente. De lá você pode mover para o app Fotos.",
      },
      {
        q: "Posso converter TikTok para MP3?",
        a: "Depois de colar o link, abra a aba Áudio. Só a faixa de áudio é baixada, salva como arquivo MP3.",
      },
      {
        q: "Posso baixar vídeos privados do TikTok?",
        a: "Não. A ferramenta vê o mesmo que um navegador sem login, então só funcionam vídeos públicos.",
      },
      {
        q: "Onde ficam os vídeos do TikTok baixados?",
        a: "No local normal de downloads do seu navegador. É a pasta Downloads no PC e no Android, ou o app Arquivos no iPhone.",
      },
      {
        q: "Preciso instalar um app ou uma extensão?",
        a: "Não. A ferramenta inteira funciona dentro do seu navegador, em qualquer aparelho.",
      },
      {
        q: "Como tirar a marca d'água do TikTok online?",
        a: "Você não precisa tirar nada. Cole aqui o link do vídeo e baixe o arquivo sem a marca d'água que o TikTok coloca quando você salva pelo app. Tudo acontece no navegador, sem instalar aplicativo.",
      },
      {
        q: "Posso baixar as fotos de um TikTok?",
        a: "Pode. Cole o link de um post de fotos e elas aparecem uma por uma, prontas para salvar. Quando o TikTok inclui música no post, ela fica na aba Áudio.",
      },
    ],
  },
  "instagram-video-downloader": {
    navLabel: "Instagram",
    h1: "Baixar vídeos do Instagram",
    title: "Baixar vídeos do Instagram: Reels, stories e fotos em HD",
    description:
      "Baixe vídeos, Reels, stories, fotos e áudio do Instagram em HD. Baixador de Instagram grátis que funciona no iPhone, Android e PC. Sem precisar de login.",
    keywords: [
      "baixar video do instagram",
      "baixar reels do instagram",
      "baixar stories do instagram",
      "baixar fotos do instagram",
      "reels do instagram para mp3",
      "salvar video do instagram",
      "baixador de instagram",
    ],
    tagline:
      "Salve vídeos, Reels, stories e fotos do Instagram em HD. Você nunca faz login e não há nada para instalar.",
    answer:
      "Cole aqui o link de um Reel, vídeo ou publicação do Instagram e ele é salvo em HD, até 1080p, sem marca d'água adicionada. Se quiser só o som, use a aba Áudio. Você não faz login no Instagram e não instala nada: tudo funciona no navegador.",
    placeholder: "Cole aqui o link de um vídeo, Reel ou publicação do Instagram",
    features: [
      {
        title: "Reels, vídeos e fotos",
        body: "Uma única ferramenta para Reels, vídeos do feed, publicações com fotos e stories públicos.",
      },
      {
        title: "Qualidade Full HD",
        body: "Os arquivos são baixados na maior resolução que o Instagram oferece, até 1080p.",
      },
      {
        title: "Sem login",
        body: "Você nunca coloca sua conta do Instagram. A ferramenta só alcança conteúdo público.",
      },
      {
        title: "Áudio em MP3",
        body: "Você pode tirar só o áudio de qualquer Reel em MP3. Ótimo para sons originais.",
      },
    ],
    stepsHeading: "Como baixar um vídeo do Instagram",
    steps: [
      {
        title: "Copie o link",
        body: "Toque no menu de três pontos ou no ícone Compartilhar da publicação ou do Reel e escolha Copiar link.",
      },
      { title: "Cole aqui", body: "Coloque o link na caixa no topo desta página e toque em Baixar." },
      {
        title: "Escolha a qualidade",
        body: "Escolha uma resolução e o MP4 é salvo no seu aparelho. Também há MP3 se você quiser só o áudio.",
      },
    ],
    deviceNote:
      "Funciona no iPhone, Android, Windows e Mac em qualquer navegador moderno. Sem app, sem extensão e sem login no Instagram.",
    faqs: [
      {
        q: "Como baixo um Reel do Instagram?",
        a: "Copie o link do Reel no menu Compartilhar, cole na caixa acima e escolha uma qualidade MP4. O Reel é salvo como um arquivo de vídeo comum.",
      },
      {
        q: "Os Reels do Instagram têm marca d'água?",
        a: "O Instagram não coloca marca d'água nos Reels, e esta ferramenta também não. O arquivo é baixado exatamente como o Instagram entrega.",
      },
      {
        q: "Posso baixar stories do Instagram?",
        a: "Stories públicos funcionam enquanto estão no ar. Cole o link do story do mesmo jeito. Stories de contas privadas não estão ao nosso alcance.",
      },
      {
        q: "Funciona sem fazer login no Instagram?",
        a: "Sim. Você nunca faz login. A ferramenta só vê conteúdo que é público.",
      },
      {
        q: "Também posso baixar fotos do Instagram?",
        a: "Cole o link de uma publicação com fotos e você recebe a imagem em resolução máxima.",
      },
      {
        q: "Posso tirar só o áudio de um Reel?",
        a: "Sim. Depois de colar o link, abra a aba Áudio para ficar só com o som.",
      },
      {
        q: "Posso salvar vídeos do Instagram no iPhone?",
        a: "Sim. Use o Safari, cole o link e baixe. O arquivo chega no app Arquivos e depois você pode mover para o app Fotos.",
      },
      {
        q: "Por que uma publicação privada não funciona?",
        a: "O baixador vê o Instagram como um visitante sem login. Conteúdo privado ou só para seguidores fica fora do alcance.",
      },
      {
        q: "Como salvar Reels do Instagram no celular?",
        a: "Copie o link do Reel em Compartilhar, cole aqui pelo navegador do celular e escolha uma qualidade. No Android ele aparece na galeria. No iPhone vai para o app Arquivos, e de lá você toca em compartilhar e escolhe Salvar Vídeo.",
      },
      {
        q: "Tem extensão para baixar Reels do Instagram?",
        a: "Tem. A extensão do PasteAndSave para Chrome e Firefox mostra um botão de download nos vídeos enquanto você navega no computador. Ela fica na página Extensão, no menu do site.",
      },
    ],
  },
  "youtube-video-downloader": {
    navLabel: "YouTube",
    h1: "Baixar vídeos do YouTube",
    title: "Baixar vídeos do YouTube em MP4 HD, grátis e online",
    description:
      "Baixador de vídeos do YouTube grátis e online. Salve vídeos e Shorts do YouTube em MP4 HD com a lista completa de qualidades. Sem cadastro e sem programas.",
    keywords: [
      "baixar video do youtube",
      "baixar youtube",
      "baixar video do youtube online",
      "youtube para mp4",
      "baixar shorts do youtube",
      "baixar youtube em hd",
      "salvar video do youtube",
    ],
    tagline:
      "Salve vídeos e Shorts do YouTube como arquivos MP4. Todas as qualidades disponíveis aparecem na lista para você escolher o tamanho que quiser.",
    answer:
      "Cole aqui o link de um vídeo ou Short do YouTube e escolha uma qualidade na lista: ele é salvo em MP4 com som, em HD quando o vídeo tem. Para ficar só com o áudio, abra a aba Áudio e escolha MP3. Funciona no navegador, sem programa e sem cadastro.",
    placeholder: "Cole aqui o link de um vídeo ou Short do YouTube",
    features: [
      {
        title: "Todas as qualidades",
        body: "Veja todas as resoluções disponíveis do vídeo e escolha a que quer guardar.",
      },
      {
        title: "Shorts também",
        body: "Links de YouTube Shorts são baixados do mesmo jeito que vídeos comuns.",
      },
      { title: "MP4 e MP3", body: "Salve o vídeo inteiro em MP4 ou fique só com o áudio em MP3." },
      {
        title: "Sem programas",
        body: "O baixador funciona no seu navegador, no celular, tablet e computador.",
      },
    ],
    stepsHeading: "Como baixar um vídeo do YouTube",
    steps: [
      {
        title: "Copie o link",
        body: "Use Compartilhar e depois Copiar link no vídeo ou no Short. Links youtu.be também funcionam.",
      },
      { title: "Cole aqui", body: "Coloque o link na caixa no topo desta página e toque em Baixar." },
      { title: "Escolha a resolução", body: "Escolha na lista de qualidades e o arquivo é salvo no seu aparelho." },
    ],
    deviceNote: "Funciona no Android, iPhone, Windows, Mac e Linux. Nada é instalado.",
    faqs: [
      {
        q: "Como baixo um vídeo do YouTube em MP4?",
        a: "Cole o link do vídeo acima e espere a lista de qualidades. Escolha uma opção MP4 e o arquivo é baixado na hora.",
      },
      {
        q: "Posso baixar YouTube Shorts?",
        a: "Sim. Um link de Shorts funciona aqui exatamente como o de um vídeo comum.",
      },
      {
        q: "Por que algumas qualidades dizem que não têm áudio?",
        a: "O YouTube guarda as maiores resoluções como faixas só de vídeo. As opções com áudio estão prontas para assistir. Os arquivos só de vídeo servem para trabalhos de edição.",
      },
      {
        q: "Posso baixar uma playlist inteira?",
        a: "Sim. Cole o link de uma playlist e a ferramenta mostra os vídeos para você baixar qualquer um sem copiar cada link. Playlists grandes aparecem até um certo limite.",
      },
      {
        q: "Posso baixar vídeos com restrição de idade ou privados?",
        a: "Não. Só funcionam vídeos que você conseguiria assistir em um navegador sem login.",
      },
      {
        q: "Existe limite de duração ou de tamanho?",
        a: "Não há um limite fixo. Vídeos longos só demoram mais para processar.",
      },
      {
        q: "Baixar vídeos do YouTube é permitido?",
        a: "Baixe apenas o que você tem direito de baixar: seus próprios vídeos, material com licença Creative Commons e vídeos cujo dono deu permissão. O que você faz com a ferramenta é responsabilidade sua.",
      },
      {
        q: "Como baixar Shorts do YouTube no Samsung?",
        a: "Igual em qualquer Android: copie o link do Short em Compartilhar, cole aqui no navegador e escolha a qualidade. O vídeo vai para a pasta de downloads e aparece no app Galeria em alguns segundos.",
      },
    ],
  },
  "facebook-video-downloader": {
    navLabel: "Facebook",
    h1: "Baixar vídeos do Facebook",
    title: "Baixar Vídeo do Facebook em HD, Grátis e Online",
    description:
      "Baixe vídeos e Reels do Facebook em HD pelo navegador do celular ou do PC. Cole o link e salve em MP4, ou só o áudio em MP3. Sem aplicativo e sem fazer login.",
    keywords: [
      "baixar video do facebook",
      "baixar videos do facebook",
      "baixar reels do facebook",
      "baixar video facebook mp4 online",
      "download video facebook",
      "salvar video do facebook",
      "facebook para mp3",
      "baixar video do facebook no celular",
    ],
    tagline:
      "Salve vídeos e Reels públicos do Facebook em HD. Tudo funciona no navegador e você nunca entra com a sua conta.",
    answer:
      "Cole o link de um vídeo ou Reel público do Facebook e aparece a lista de qualidades que o Facebook tem para ele: HD ou um arquivo menor. O vídeo é salvo como MP4 comum. Se você só quer o som, abra a aba Áudio e escolha MP3. Não precisa de aplicativo nem de conta.",
    placeholder: "Cole aqui o link do vídeo ou Reel do Facebook",
    features: [
      {
        title: "Qualidade HD",
        body: "Você vê todas as qualidades que o Facebook oferece para o vídeo e escolhe a HD quando existe.",
      },
      {
        title: "Vídeos e Reels",
        body: "Vídeos do feed, Reels e vídeos do Facebook Watch são baixados do mesmo jeito.",
      },
      {
        title: "MP4 e MP3",
        body: "Salve o vídeo em MP4, ou só a faixa de áudio em MP3 pela aba Áudio.",
      },
      {
        title: "Sem login",
        body: "Você nunca digita a sua conta do Facebook. A ferramenta só alcança vídeos públicos.",
      },
    ],
    stepsHeading: "Como baixar um vídeo do Facebook",
    steps: [
      { title: "Copie o link", body: "No vídeo do Facebook, toque em Compartilhar e depois em Copiar link." },
      { title: "Cole aqui", body: "Coloque o link na caixa do topo desta página e toque em Baixar." },
      { title: "Escolha a qualidade", body: "Escolha HD ou um arquivo menor e o MP4 é salvo no seu aparelho." },
    ],
    deviceNote:
      "Funciona no Android, iPhone, Windows e Mac em qualquer navegador. Não há nada para instalar.",
    faqs: [
      {
        q: "Como baixar vídeo do Facebook no celular?",
        a: "Copie o link do vídeo em Compartilhar e Copiar link, abra esta página no navegador do celular, cole o link e escolha a qualidade. O MP4 vai para os downloads e depois aparece na galeria.",
      },
      {
        q: "Como baixar vídeo do Facebook em HD?",
        a: "Cole o link acima e escolha o MP4 com a maior resolução da lista. Na maioria dos vídeos é 720p ou 1080p.",
      },
      {
        q: "Dá para baixar Reels do Facebook?",
        a: "Dá. Copie o link do Reel e cole aqui, do mesmo jeito que um vídeo normal.",
      },
      {
        q: "Dá para baixar vídeos de grupos privados ou posts só para amigos?",
        a: "Não. A ferramenta vê o Facebook como um navegador sem login, então só alcança vídeos públicos.",
      },
      {
        q: "Como salvar os meus próprios vídeos privados do Facebook?",
        a: "Use a exportação do próprio Facebook: Configurações, depois Suas informações e então Baixar suas informações. Nenhum site de fora deveria pedir a sua senha do Facebook para isso.",
      },
      {
        q: "Por que algumas opções HD dizem sem áudio?",
        a: "Às vezes o Facebook guarda a melhor faixa de vídeo separada do som. Escolha uma opção com áudio, ou a ferramenta junta as duas quando consegue.",
      },
      {
        q: "Funciona no iPhone?",
        a: "Funciona. Abra esta página no Safari, cole o link e baixe. O arquivo vai para o app Arquivos e de lá você passa para o Fotos.",
      },
      {
        q: "Esse baixador de Facebook é grátis?",
        a: "É. Não tem cadastro nem limite de downloads.",
      },
    ],
  },
};
