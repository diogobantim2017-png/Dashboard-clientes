/*
 * Regras do Mapa de cruzamentos.
 * Tudo aqui é cálculo puro: ler colunas da planilha, limpar nomes,
 * evitar linhas repetidas e montar os números do painel.
 */
(function (raiz, fabrica) {
  const api = fabrica();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else raiz.Regras = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VERSAO = '12';
  const SEM_SETOR = 'Sem setor';
  const SETORES = ['Bancos', 'Seguros', 'Varejo', 'Telecom', 'Saúde', 'Energia', 'Indústria', 'Governo', 'Tecnologia', 'Serviços', 'Outro'];
  const INTERACOES = ['Visita ao estande', 'Reunião agendada', 'Palestra ou painel', 'Sala VIP', 'Almoço', 'Jantar', 'Café da manhã', 'Coquetel', 'Happy hour', 'Workshop', 'Convidado'];
  const SEM_MU = 'Sem MU';
  const SEM_GRADE = 'Não informado';
  const INTERACAO_PADRAO = 'Participou do evento';
  // De onde veio cada linha: listas de relacionamento (convidados, almoços, reuniões…) ou scan de crachá (estande e ativações).
  const ORIGEM_PADRAO = 'relacionamento';
  const ORIGEM_SCAN = 'scan';
  const ROTULO_ORIGEM = { relacionamento: 'Relacionamento', scan: 'Scan de crachá' };
  const SCAN_PADRAO = 'Visita ao estande';
  const ehScan = (l) => Boolean(l) && l.origem === ORIGEM_SCAN;
  // Coluna "Origem" de cada linha: "Scan de crachá" (ou Sim, numa coluna "Scan de crachá?") vira scan; "Relacionamento" (ou Não) vira relacionamento.
  // O que não der para entender fica vazio, e a linha entra com o tipo escolhido na hora de subir.
  const normalizaOrigem = (valor) => {
    const k = chave(valor);
    if (!k) return '';
    if (/\b(scan|scans|scanner|escaneado|escaneada|escaneamento|cracha|crachas|badge|badges|leitura|leituras|lead retrieval)\b/.test(k)) return ORIGEM_SCAN;
    if (['sim', 's', 'x', 'yes', 'y', 'true', 'verdadeiro', '1'].includes(k)) return ORIGEM_SCAN;
    if (/\b(relacionamento|convite|convites|convidado|convidados|convidada|hospitalidade|lista|listas|inscricao|inscritos|check in|checkin)\b/.test(k)) return ORIGEM_PADRAO;
    if (['nao', 'n', 'no', 'false', 'falso', '0'].includes(k)) return ORIGEM_PADRAO;
    return '';
  };

  /* ---------- Texto ---------- */

  // Guarda o resultado de contas de texto que se repetem muito (o mesmo nome de empresa aparece em milhares de linhas).
  const lembra = (fn) => {
    const guardado = new Map();
    return (t) => {
      const k = String(t ?? '');
      let v = guardado.get(k);
      if (v === undefined) {
        v = fn(k);
        if (guardado.size > 50000) guardado.clear();
        guardado.set(k, v);
      }
      return v;
    };
  };
  const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const limpa = (t) => String(t ?? '').replace(/[\u200B-\u200D\uFEFF\u00A0\t\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
  const chave = lembra((t) => semAcento(limpa(t)).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
  const chaveCabecalho = (t) => semAcento(String(t ?? '')).toLowerCase().replace(/[^a-z0-9]/g, '');
  const temTermo = (texto, termo) => ` ${texto} `.includes(` ${termo} `);

  const ACRONIMOS = new Set(['CEO', 'CFO', 'CIO', 'CTO', 'COO', 'CMO', 'CDO', 'CISO', 'CRO', 'CHRO', 'CPO', 'CSO', 'VP', 'SVP', 'EVP',
    'TI', 'IT', 'RH', 'HR', 'CX', 'UX', 'UI', 'BI', 'AI', 'IA', 'ESG', 'PMO', 'SAP', 'CRM', 'ERP', 'B2B', 'B2C', 'BPO', 'LGPD',
    'DPO', 'TIM', 'XP', 'BTG', 'BV', 'BRB', 'BRF', 'JBS', 'WEG', 'CQCS', 'BB', 'CEF', 'SA']);
  const MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'para', 'por', 'of', 'the', 'and', 'y', 'del', 'la', 'a', 'o']);
  const VOGAIS = /[aeiouáéíóúâêôãõàü]/i;

  // Só mexe em nomes escritos TODO EM MAIÚSCULAS ou todo em minúsculas.
  const capitaliza = (texto) => {
    const t = limpa(texto);
    const letras = t.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, '');
    const tudoMaiusculo = letras.length > 3 && letras === letras.toUpperCase();
    const tudoMinusculo = letras.length > 0 && letras === letras.toLowerCase();
    if (!tudoMaiusculo && !tudoMinusculo) return t;
    const palavra = (p, primeira) => p.split('-').map((pedaco) => {
      const base = pedaco.toLowerCase();
      if (!base) return pedaco;
      if (!primeira && MINUSCULAS.has(base)) return base;
      if (ACRONIMOS.has(pedaco.toUpperCase())) return pedaco.toUpperCase();
      if (/\d/.test(pedaco) || (base.length <= 3 && !VOGAIS.test(base))) return pedaco.toUpperCase();
      return base.charAt(0).toUpperCase() + base.slice(1);
    }).join('-');
    return t.split(' ').map((p, i) => palavra(p, i === 0)).join(' ');
  };

  /* ---------- Empresas ---------- */

  const SUFIXO = /[\s,.-]+(s\.?\s*\/?\s*a\.?|ltda\.?|limitada|eireli|epp|inc\.?|llc|ltd\.?|limited|corp\.?|corporation|holding|participa[cç](?:[oõ]es|ao)|group)$/i;
  const tiraSufixos = (nome) => {
    let t = limpa(nome);
    let antes;
    do {
      antes = t;
      t = t.replace(SUFIXO, '').replace(/[\s,.;:-]+$/, '').trim();
    } while (t !== antes && t.length > 1);
    return t || limpa(nome);
  };
  const empresaExibicao = (nome) => capitaliza(tiraSufixos(nome));
  const chaveEmpresa = lembra((nome) => chave(tiraSufixos(nome)));
  const ehCapgemini = (nome, dominioEmail) => /\bcapgemini\b/.test(chaveEmpresa(nome)) || /(^|\.)capgemini\.com$/.test(dominioEmail || '');
  // O que aparece no campo empresa mas não é empresa (comum em scan de crachá): conta como "sem empresa".
  const NAO_E_EMPRESA = new Set(['n a', 'na', 'n d', 'nd', 'nao informado', 'nao informada', 'nao informou', 'nao se aplica', 'nao possui', 'nao tem',
    'nenhum', 'nenhuma', 'sem empresa', 'x', 'xx', 'xxx', 'null', 'none', 'n', 'nao', 'outro', 'outros', 'outra', 'particular', 'pessoa fisica', 'pf',
    'autonomo', 'autonoma', 'estudante', 'universitario', 'universitaria', 'desempregado', 'desempregada', 'aposentado', 'aposentada',
    'freelancer', 'freelance', 'independente', 'self employed', 'student', 'unemployed', 'retired', 'teste', 'test', '0']);
  const naoEEmpresa = (nome) => { const k = chaveEmpresa(nome); return !k || NAO_E_EMPRESA.has(k); };

  const GRATUITOS = new Set(['gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.com.br', 'outlook.com', 'outlook.com.br', 'live.com',
    'live.com.br', 'msn.com', 'yahoo.com', 'yahoo.com.br', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'bol.com.br', 'uol.com.br',
    'terra.com.br', 'ig.com.br', 'globo.com', 'globomail.com', 'r7.com', 'zipmail.com.br', 'protonmail.com', 'proton.me']);
  const IGNORAR_DOMINIO = new Set(['com', 'br', 'net', 'org', 'gov', 'edu', 'co', 'io', 'app', 'info', 'biz', 'adv', 'ind', 'emp', 'mail', 'email', 'corp']);
  const dominio = (email) => {
    const m = limpa(email).toLowerCase().match(/@([a-z0-9.-]+\.[a-z]{2,})$/);
    return m ? m[1] : '';
  };
  const dominioCorporativo = (email) => {
    const d = dominio(email);
    return d && !GRATUITOS.has(d) ? d : '';
  };
  const empresaDoDominio = (d) => {
    const partes = String(d || '').split('.');
    const nucleo = partes.filter((p) => p && !IGNORAR_DOMINIO.has(p));
    const base = nucleo.length ? nucleo[nucleo.length - 1] : partes[0] || '';
    return capitaliza(base.replace(/-/g, ' '));
  };

  /* ---------- Setor ---------- */

  const SETOR_SINONIMOS = [
    ['Bancos', ['banco', 'bancos', 'bank', 'banking', 'financeiro', 'financeira', 'financial', 'financial services', 'servicos financeiros',
      'fintech', 'cooperativa', 'credito', 'investimentos', 'meios de pagamento', 'pagamentos', 'bancos e financas', 'financas']],
    ['Seguros', ['seguro', 'seguros', 'seguradora', 'insurance', 'previdencia', 'resseguro', 'capitalizacao', 'corretora de seguros']],
    ['Varejo', ['varejo', 'retail', 'consumo', 'bens de consumo', 'cpg', 'e commerce', 'ecommerce', 'atacado', 'supermercado', 'moda', 'varejo e consumo']],
    ['Telecom', ['telecom', 'telecomunicacoes', 'telco', 'telecommunications', 'midia', 'media', 'tmt']],
    ['Saúde', ['saude', 'health', 'healthcare', 'hospital', 'farma', 'farmaceutica', 'pharma', 'life sciences', 'ciencias da vida']],
    ['Energia', ['energia', 'energy', 'utilities', 'utility', 'oleo e gas', 'oil gas', 'oil and gas', 'petroleo', 'mineracao', 'mining', 'saneamento']],
    ['Indústria', ['industria', 'manufatura', 'manufacturing', 'automotivo', 'automotive', 'quimica', 'siderurgia', 'agro', 'agronegocio', 'aeroespacial']],
    ['Governo', ['governo', 'government', 'setor publico', 'publico', 'public sector', 'prefeitura']],
    ['Tecnologia', ['tecnologia', 'technology', 'tech', 'ti', 'software', 'it']],
    ['Serviços', ['servicos', 'services', 'consultoria', 'logistica', 'transporte', 'educacao', 'turismo', 'aviacao']],
    ['Outro', ['outro', 'outros', 'other']],
  ];
  const normalizaSetor = (valor) => {
    const k = chave(valor);
    if (!k) return '';
    if (k === chave(SEM_SETOR)) return SEM_SETOR;
    for (const [setor, lista] of SETOR_SINONIMOS) if (k === chave(setor) || lista.includes(k)) return setor;
    for (const [setor, lista] of SETOR_SINONIMOS) if (lista.some((s) => s.length >= 5 && temTermo(k, s))) return setor;
    return capitaliza(limpa(valor));
  };

  const PISTAS_SETOR = [
    ['Seguros', ['seguro', 'seguros', 'seguradora', 'previdencia', 'capitalizacao', 'porto seguro', 'sulamerica', 'sul america', 'mapfre',
      'tokio marine', 'allianz', 'zurich', 'liberty', 'icatu', 'brasilprev', 'insurance']],
    ['Bancos', ['banco', 'bank', 'financeira', 'credito', 'cooperativa', 'fintech', 'investimentos', 'pagamentos', 'sicoob', 'sicredi',
      'nubank', 'itau', 'bradesco', 'santander', 'caixa economica', 'btg', 'safra', 'banrisul', 'xp', 'c6', 'cielo', 'stone', 'pagseguro']],
    ['Telecom', ['telecom', 'telco', 'telefonica', 'vivo', 'claro', 'tim', 'oi', 'algar', 'embratel']],
    ['Saúde', ['hospital', 'saude', 'health', 'farma', 'pharma', 'laboratorio', 'laboratorios', 'clinica', 'medicina', 'unimed', 'hapvida',
      'amil', 'dasa', 'fleury', 'einstein']],
    ['Energia', ['energia', 'eletrica', 'petrobras', 'petroleo', 'gas', 'power', 'enel', 'cemig', 'copel', 'eletrobras', 'raizen', 'vale',
      'sabesp', 'mineracao', 'energy']],
    ['Varejo', ['lojas', 'magazine', 'varejo', 'supermercado', 'supermercados', 'atacadista', 'atacadao', 'carrefour', 'americanas',
      'renner', 'riachuelo', 'casas bahia', 'mercado livre', 'boticario', 'natura', 'ambev', 'pao de acucar', 'assai', 'drogasil', 'retail']],
    ['Indústria', ['industria', 'industrias', 'metalurgica', 'siderurgica', 'automotiva', 'motors', 'quimica', 'gerdau', 'embraer', 'weg',
      'braskem', 'suzano', 'jbs', 'brf']],
    ['Governo', ['prefeitura', 'governo', 'ministerio', 'secretaria', 'tribunal', 'camara', 'senado', 'assembleia', 'autarquia', 'detran']],
    ['Tecnologia', ['software', 'tecnologia', 'technology', 'sistemas', 'cloud', 'totvs', 'microsoft', 'google', 'aws', 'oracle', 'sap',
      'salesforce', 'databricks', 'ibm', 'servicenow']],
  ];
  const inferirSetor = (empresa) => {
    const k = chave(empresa);
    for (const [setor, termos] of PISTAS_SETOR) if (termos.some((t) => temTermo(k, t))) return setor;
    return SEM_SETOR;
  };

  /* ---------- Tipo de interação ---------- */

  const PISTAS_INTERACAO = [
    ['Sala VIP', ['vip', 'lounge']],
    ['Reunião agendada', ['reuniao', 'reunioes', 'meeting', 'meetings', 'agenda', 'agendada', 'agendado']],
    ['Almoço', ['almoco', 'almocos', 'lunch']],
    ['Jantar', ['jantar', 'jantares', 'dinner']],
    ['Café da manhã', ['cafe', 'breakfast']],
    ['Happy hour', ['happy hour', 'happyhour']],
    ['Coquetel', ['coquetel', 'coqueteis', 'cocktail', 'drinks']],
    ['Workshop', ['workshop', 'oficina', 'hands on']],
    ['Palestra ou painel', ['palestra', 'painel', 'talk', 'keynote', 'sessao', 'session', 'apresentacao', 'palestrante', 'painelista', 'speaker']],
    ['Visita ao estande', ['estande', 'stand', 'booth', 'visita', 'visitou', 'cracha', 'badge', 'scan']],
    ['Convidado', ['convidado', 'convidada', 'convidados', 'convite', 'guest']],
  ];
  const normalizaInteracao = (valor) => {
    const k = chave(valor);
    if (!k) return INTERACAO_PADRAO;
    for (const [tipo, termos] of PISTAS_INTERACAO) if (k === chave(tipo) || termos.some((t) => temTermo(k, t))) return tipo;
    if (k === chave(INTERACAO_PADRAO)) return INTERACAO_PADRAO;
    const t = limpa(valor);
    return t.charAt(0).toUpperCase() + t.slice(1);
  };

  /* ---------- Grade (nível do cargo) e MU ---------- */

  const ORDEM_GRADES = ['C-Level', 'VP', 'Diretor', 'Supex', 'Superintendente', 'Gerente', 'Coordenador', 'Especialista', 'Analista'];
  const PISTAS_GRADE = [
    ['C-Level', ['ceo', 'cfo', 'cio', 'cto', 'coo', 'cmo', 'cdo', 'ciso', 'cro', 'chro', 'cpo', 'cso', 'chief', 'presidente', 'president',
      'fundador', 'fundadora', 'founder', 'cofundador', 'socio', 'socia', 'owner', 'c level', 'clevel']],
    ['VP', ['vp', 'svp', 'evp', 'avp', 'vice presidente', 'vice president', 'vicepresidente', 'vice presidencia']],
    ['Supex', ['supex', 'superintendente executivo', 'superintendente executiva', 'superintendencia executiva']],
    ['Superintendente', ['superintendente', 'superintendencia']],
    ['Diretor', ['diretor', 'diretora', 'diretores', 'director', 'diretoria', 'head']],
    ['Gerente', ['gerente', 'gerentes', 'manager', 'gerencia', 'gestor', 'gestora']],
    ['Coordenador', ['coordenador', 'coordenadora', 'coordinator', 'coordenacao', 'supervisor', 'supervisora', 'lider', 'leader', 'lead']],
    ['Especialista', ['especialista', 'specialist', 'consultor', 'consultora', 'consultant', 'arquiteto', 'arquiteta', 'architect',
      'engenheiro', 'engenheira', 'engineer', 'cientista', 'scientist', 'expert']],
    ['Analista', ['analista', 'analyst', 'assistente', 'assistant', 'estagiario', 'estagiaria', 'trainee', 'auxiliar', 'intern']],
  ];
  const inferirGrade = lembra((texto) => {
    const k = chave(texto);
    if (!k) return '';
    // "Vice-presidente" é VP (não presidente); "Product Owner" não é dono da empresa.
    if (temTermo(k, 'vice') || ['vp', 'svp', 'evp', 'avp'].some((t) => temTermo(k, t))) return 'VP';
    if (temTermo(k, 'product owner') || temTermo(k, 'po')) return 'Especialista';
    for (const [grade, termos] of PISTAS_GRADE) if (termos.some((t) => temTermo(k, t))) return grade;
    return '';
  });
  // Grade da planilha (se tiver a coluna) ou um palpite pelo cargo.
  const normalizaGrade = (valor, cargo) => {
    const informada = limpa(valor);
    if (informada) return inferirGrade(informada) || capitaliza(informada);
    return inferirGrade(cargo) || SEM_GRADE;
  };
  // Grade de uma linha já salva: a que veio na planilha ou, se não veio (listas antigas), a do cargo.
  const gradeDaLinha = (l) => {
    const g = limpa(l && l.grade);
    if (g && g !== SEM_GRADE) return g;
    return inferirGrade(l && l.cargo) || SEM_GRADE;
  };
  const posicaoGrade = (g) => { const i = ORDEM_GRADES.indexOf(g); return i < 0 ? (g === SEM_GRADE ? 999 : 500) : i; };
  const normalizaMU = (valor) => {
    const t = limpa(valor);
    if (!t) return '';
    return t.replace(/\s+/g, '').length <= 6 ? t.toUpperCase() : capitaliza(t);
  };

  /* ---------- Datas ---------- */

  const MESES_PT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const MESES_EN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const doisDigitos = (n) => String(n).padStart(2, '0');
  const dataValida = (ano, mes, dia) => {
    if (!(ano >= 2000 && ano <= 2100 && mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31)) return '';
    const d = new Date(Date.UTC(ano, mes - 1, dia));
    if (d.getUTCMonth() !== mes - 1) return '';
    return `${ano}-${doisDigitos(mes)}-${doisDigitos(dia)}`;
  };
  const dataISO = (valor) => {
    if (valor === null || valor === undefined || valor === '') return '';
    if (valor instanceof Date) {
      if (Number.isNaN(valor.getTime())) return '';
      return dataValida(valor.getFullYear(), valor.getMonth() + 1, valor.getDate());
    }
    if (typeof valor === 'number') valor = String(valor);
    const t = limpa(valor);
    if (!t) return '';
    if (/^\d{4}$/.test(t)) return dataValida(+t, 1, 1);
    if (/^\d{5}(\.\d+)?$/.test(t)) {
      const serie = Math.floor(Number(t));
      if (serie > 36000 && serie < 75000) {
        const d = new Date(Date.UTC(1899, 11, 30) + serie * 86400000);
        return dataValida(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
      }
    }
    // Também aceita data com hora (ex.: "24/08/2026 10:31", "2026-08-24T10:31:22"), como vem nos scans de crachá.
    let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) return dataValida(+m[1], +m[2], +m[3]);
    m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
    if (m) {
      let ano = +m[3];
      if (ano < 100) ano += 2000;
      // dia/mês (Brasil); se não existir, tenta mês/dia (sistemas em inglês: 08/24/2026).
      return dataValida(ano, +m[2], +m[1]) || dataValida(ano, +m[1], +m[2]);
    }
    const sa = semAcento(t).toLowerCase();
    m = sa.match(/^(\d{1,2})[\s.-]*(?:de\s+)?([a-z]{3})[a-z]*\.?[\s.,-]*(?:de\s+)?(\d{4})/);
    if (m) {
      let mes = MESES_PT.indexOf(m[2]);
      if (mes < 0) mes = MESES_EN.indexOf(m[2]);
      if (mes >= 0) return dataValida(+m[3], mes + 1, +m[1]);
    }
    // "Aug 24, 2026" (inglês, mês antes do dia)
    m = sa.match(/^([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/);
    if (m) {
      let mes = MESES_EN.indexOf(m[1]);
      if (mes < 0) mes = MESES_PT.indexOf(m[1]);
      if (mes >= 0) return dataValida(+m[3], mes + 1, +m[2]);
    }
    return '';
  };

  const anoDe = (data) => String(data || '').slice(0, 4);
  const semDia = (data) => /-01-01$/.test(String(data || '').slice(0, 10));

  /* ---------- Colunas da planilha ---------- */

  // Nomes de coluna aceitos para cada informação (inclui os que aparecem nos arquivos de scan de crachá dos eventos).
  const CAMPOS = [
    { id: 'evento', rotulo: 'Evento', sinonimos: ['evento', 'nomedoevento', 'nomeevento', 'event', 'eventname', 'eventoparticipado'] },
    { id: 'data', rotulo: 'Data do evento (ou só o ano)', sinonimos: ['datadoevento', 'dataevento', 'datadoscan', 'datadaleitura', 'datadacaptura', 'datadavisita',
      'datahoradoscan', 'datahoradaleitura', 'datahora', 'dataehora', 'datadocheckin', 'datacheckin', 'scandate', 'scandatetime', 'datescanned', 'scannedat',
      'scannedon', 'captureddate', 'capturedat', 'datetime', 'timestamp', 'data', 'date', 'eventdate', 'dia', 'datadeinicio', 'datainicio', 'ano', 'year', 'anodoevento'] },
    { id: 'empresa', rotulo: 'Empresa', sinonimos: ['empresa', 'nomedaempresa', 'company', 'companyname', 'companhia', 'organizacao', 'organization',
      'organisation', 'instituicao', 'empresacliente', 'cliente', 'account', 'accountname', 'conta', 'empresadoparticipante', 'empresadovisitante', 'employer'] },
    { id: 'mu', rotulo: 'MU', sinonimos: ['mu', 'mus', 'marketunit', 'marketunits', 'unidadedemercado', 'unidade', 'bu', 'businessunit', 'unidadedenegocio', 'unidadedenegocios'] },
    { id: 'setor', rotulo: 'Setor', sinonimos: ['setor', 'setordaempresa', 'segmento', 'industry', 'industria', 'vertical', 'ramo', 'ramodeatividade'] },
    { id: 'nome', rotulo: 'Nome', sinonimos: ['nomecompleto', 'fullname', 'nome', 'name', 'nomedoparticipante', 'nomedovisitante', 'nomedolead', 'nomedocontato',
      'nomedoinscrito', 'participante', 'visitante', 'convidado', 'convidada', 'attendee', 'attendeename', 'participantname', 'visitorname', 'leadname',
      'contato', 'primeironome', 'firstname', 'prenome'] },
    { id: 'sobrenome', rotulo: 'Sobrenome (se vier separado)', sinonimos: ['sobrenome', 'lastname', 'surname', 'ultimonome', 'familyname'] },
    { id: 'cargo', rotulo: 'Cargo', sinonimos: ['cargo', 'jobtitle', 'title', 'funcao', 'position', 'role', 'cargoatual', 'cargofuncao', 'cargodoparticipante',
      'jobposition', 'jobrole', 'ocupacao', 'occupation', 'profissao'] },
    { id: 'grade', rotulo: 'Grade (nível do cargo)', sinonimos: ['grade', 'nivel', 'niveldocargo', 'senioridade', 'nivelhierarquico', 'hierarquia', 'level', 'seniority', 'grau'] },
    { id: 'email', rotulo: 'E-mail (só para achar a empresa)', sinonimos: ['emailcorporativo', 'email', 'emailprofissional', 'emailaddress',
      'enderecodeemail', 'mail', 'ecorreio', 'emaildoparticipante', 'emaildovisitante', 'workemail', 'businessemail'] },
    { id: 'interacao', rotulo: 'Tipo de interação (almoço, coquetel…)', sinonimos: ['tipodeinteracao', 'interacao', 'tipodecontato', 'tipodeparticipacao',
      'touchpoint', 'interaction', 'acao', 'tipodeacao', 'atividade', 'tipodeatividade', 'formato', 'momento', 'ativacao', 'experiencia',
      'pontodeleitura', 'pontodescan', 'pontodecaptura', 'localdaleitura', 'localdoscan', 'localdacaptura', 'estacaodeleitura', 'scanpoint', 'scanlocation', 'tipo'] },
    { id: 'origem', rotulo: 'Origem (relacionamento ou scan de crachá)', sinonimos: ['origem', 'origemdalinha', 'origemdocontato', 'origemdolead', 'origemdainteracao',
      'fontedolead', 'leadsource', 'comochegou', 'scandecracha', 'veiodoscan', 'veiodoscandecracha', 'escaneado', 'escaneada', 'fonte', 'source'] },
    { id: 'observacoes', rotulo: 'Observações', sinonimos: ['observacoes', 'observacao', 'obs', 'notas', 'notes', 'comentarios', 'comentario', 'comments',
      'anotacoes', 'anotacao', 'leadnotes', 'notasdolead', 'interesse', 'interesses', 'classificacao', 'temperatura', 'qualificacao'] },
  ];

  // Liga cada campo a uma coluna. Primeiro nomes exatos, depois começos parecidos.
  const mapeiaColunas = (cabecalho) => {
    const chaves = cabecalho.map(chaveCabecalho);
    const usadas = new Set();
    const mapa = {};
    for (const campo of CAMPOS) {
      for (const s of campo.sinonimos) {
        const i = chaves.findIndex((k, j) => k === s && !usadas.has(j));
        if (i >= 0) { mapa[campo.id] = i; usadas.add(i); break; }
      }
    }
    for (const campo of CAMPOS) {
      if (mapa[campo.id] !== undefined) continue;
      for (const s of campo.sinonimos) {
        if (s.length < 4) continue;
        const i = chaves.findIndex((k, j) => k && k.startsWith(s) && !usadas.has(j));
        if (i >= 0) { mapa[campo.id] = i; usadas.add(i); break; }
      }
    }
    return mapa;
  };

  // Acha a linha de cabeçalho nas 15 primeiras (a planilha pode ter título em cima).
  const achaCabecalho = (tabela) => {
    let melhor = 0;
    let pontos = -1;
    const limite = Math.min(tabela.length, 15);
    for (let i = 0; i < limite; i += 1) {
      const linha = tabela[i] || [];
      const mapa = mapeiaColunas(linha.map((c) => String(c ?? '')));
      const p = Object.keys(mapa).length + (mapa.empresa !== undefined ? 2 : 0);
      if (p > pontos) { pontos = p; melhor = i; }
    }
    return melhor;
  };

  // Lê CSV separado por ; , tab ou |, com células entre aspas.
  const lerCSV = (texto) => {
    const t = String(texto ?? '').replace(/^\uFEFF/, '');
    const primeira = t.split(/\r?\n/).find((l) => l.trim()) || '';
    const conta = (ch) => primeira.split(ch).length - 1;
    const sep = [',', '\t', '|'].reduce((melhor, ch) => (conta(ch) > conta(melhor) ? ch : melhor), ';');
    const linhas = [];
    let linha = [];
    let campo = '';
    let aspas = false;
    for (let i = 0; i < t.length; i += 1) {
      const c = t[i];
      if (aspas) {
        if (c === '"') {
          if (t[i + 1] === '"') { campo += '"'; i += 1; } else aspas = false;
        } else campo += c;
      } else if (c === '"' && campo === '') aspas = true;
      else if (c === sep) { linha.push(campo); campo = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && t[i + 1] === '\n') i += 1;
        linha.push(campo);
        linhas.push(linha);
        linha = [];
        campo = '';
      } else campo += c;
    }
    if (campo !== '' || linha.length) { linha.push(campo); linhas.push(linha); }
    return linhas;
  };

  // Lê o que foi copiado do Excel (colunas separadas por tab; o Excel põe aspas em células com quebra de linha).
  const lerTSV = (texto) => {
    const t = String(texto ?? '').replace(/^﻿/, '');
    const linhas = [];
    let linha = [];
    let campo = '';
    let aspas = false;
    for (let i = 0; i < t.length; i += 1) {
      const c = t[i];
      if (aspas) {
        if (c === '"') {
          if (t[i + 1] === '"') { campo += '"'; i += 1; } else aspas = false;
        } else campo += c;
      } else if (c === '"' && campo === '') aspas = true;
      else if (c === '\t') { linha.push(campo); campo = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && t[i + 1] === '\n') i += 1;
        linha.push(campo);
        linhas.push(linha);
        linha = [];
        campo = '';
      } else campo += c;
    }
    if (campo !== '' || linha.length) { linha.push(campo); linhas.push(linha); }
    return linhas.filter((l) => l.some((c) => limpa(c) !== ''));
  };

  // Identificador fixo a partir de um texto (ex.: "usuário|dia" vira sempre o mesmo código).
  const uuidDe = (texto) => {
    let h1 = 1779033703; let h2 = 3144134277; let h3 = 1013904242; let h4 = 2773480762;
    const str = String(texto ?? '');
    for (let i = 0; i < str.length; i += 1) {
      const k = str.charCodeAt(i);
      h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
      h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
      h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
      h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
    }
    h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
    h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
    h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
    h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
    h1 ^= (h2 ^ h3 ^ h4); h2 ^= h1; h3 ^= h1; h4 ^= h1;
    const hex = [h1, h2, h3, h4].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89ab'[parseInt(hex[16], 16) % 4]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  };

  /* ---------- Linhas ---------- */

  const chaveLinha = (l) => [chave(l.evento), String(l.data_evento || '').slice(0, 10), chaveEmpresa(l.empresa), chave(l.nome), chave(l.interacao), chave(l.observacoes)].join('|');
  // Uma leitura de crachá: a mesma pessoa, no mesmo dia, no mesmo lugar (estande, palestra…) conta uma vez só.
  const chaveLeitura = (l) => [chave(l.evento), String(l.data_evento || '').slice(0, 10), chaveEmpresa(l.empresa), chave(l.nome), chave(l.interacao)].join('|');
  const nomeDaLista = (l) => limpa(l.lista) || limpa(String(l.arquivo || '').replace(/\.[a-z0-9]{2,5}$/i, '')) || 'Lista sem nome';

  const ehLinhaExemplo = (empresa, observacoes) => /\(exemplo\)\s*$/i.test(limpa(empresa)) || chave(observacoes).includes('linha de exemplo');

  /*
   * Transforma as linhas da planilha em interações prontas para o banco.
   * tabela: linhas de dados (sem o cabeçalho), cada uma um array de células.
   * mapa: { campo: índice da coluna }.
   * contexto: { existentes, apelidos, eventoPadrao, dataPadrao, anoPadrao, eventosExtras, lista, origem, interacaoPadrao }.
   * Só linhas idênticas (todas as colunas iguais) contam como repetidas. Almoço e coquetel
   * da mesma pessoa no mesmo evento são duas interações.
   * Scan de crachá (origem "scan"): a mesma pessoa lida mais de uma vez no mesmo dia e no mesmo lugar conta uma vez;
   * em dias diferentes ou em lugares diferentes (estande e palestra), conta separado.
   */
  const preparaLinhas = (tabela, mapa, contexto = {}) => {
    const existentes = contexto.existentes || [];
    const apelidos = new Map((contexto.apelidos || []).map((a) => [a.apelido, a.empresa]));
    const eventoPadrao = limpa(contexto.eventoPadrao);
    const anoPadrao = /^\d{4}$/.test(String(contexto.anoPadrao || '').trim()) ? String(contexto.anoPadrao).trim() : '';
    const dataPadrao = dataISO(contexto.dataPadrao) || (anoPadrao ? `${anoPadrao}-01-01` : '');
    const lista = limpa(contexto.lista);
    // Tipo da lista escolhido na hora de subir; a coluna "Origem" de cada linha, se existir, vale mais.
    const origemPadrao = contexto.origem === ORIGEM_SCAN ? ORIGEM_SCAN : ORIGEM_PADRAO;
    const lugarScan = limpa(contexto.interacaoPadrao) || SCAN_PADRAO;
    // No scan, só vale o que for um lugar conhecido (estande, palestra…); o resto (ex.: "Congressista") vira o lugar escolhido.
    const tipoDaLinha = (bruto, scanLinha) => {
      if (!scanLinha) return normalizaInteracao(bruto);
      const tipo = normalizaInteracao(bruto || lugarScan);
      return INTERACOES.includes(tipo) ? tipo : normalizaInteracao(lugarScan);
    };

    const eventosConhecidos = new Map();
    const empresasConhecidas = new Map();
    const contagemExistente = new Map();
    const leiturasExistentes = new Set();
    const anosPorEmpresa = new Map();
    for (const l of existentes) {
      if (ehScan(l) && limpa(l.nome)) leiturasExistentes.add(chaveLeitura(l));
      const ke = chave(l.evento);
      if (!eventosConhecidos.has(ke)) eventosConhecidos.set(ke, { evento: l.evento, data: String(l.data_evento || '').slice(0, 10) });
      const kc = chaveEmpresa(l.empresa);
      const atual = empresasConhecidas.get(kc) || { empresa: l.empresa, setor: SEM_SETOR, mu: '' };
      if (atual.setor === SEM_SETOR && l.setor && l.setor !== SEM_SETOR) atual.setor = l.setor;
      if (!atual.mu && l.mu) atual.mu = l.mu;
      empresasConhecidas.set(kc, atual);
      const k = chaveLinha(l);
      contagemExistente.set(k, (contagemExistente.get(k) || 0) + 1);
      if (!anosPorEmpresa.has(kc)) anosPorEmpresa.set(kc, new Set());
      anosPorEmpresa.get(kc).add(anoDe(l.data_evento));
    }
    for (const e of contexto.eventosExtras || []) {
      const ke = chave(e.evento);
      if (ke && !eventosConhecidos.has(ke)) eventosConhecidos.set(ke, { evento: e.evento, data: dataISO(e.data) });
    }

    const celula = (linha, campo) => (mapa[campo] === undefined ? '' : linha[mapa[campo]]);
    const texto = (linha, campo) => limpa(celula(linha, campo));

    // 1ª passada: domínio de e-mail -> empresa.
    const empresaPorDominio = new Map();
    const juntas = (nome) => chaveEmpresa(nome).replace(/ /g, '');
    const doArquivoJuntas = new Map();
    for (const linha of tabela) {
      const d = dominioCorporativo(texto(linha, 'email'));
      const e = texto(linha, 'empresa');
      if (e && !naoEEmpresa(e) && !doArquivoJuntas.has(juntas(e))) doArquivoJuntas.set(juntas(e), e);
      if (d && e && !naoEEmpresa(e) && !empresaPorDominio.has(d)) empresaPorDominio.set(d, e);
    }
    const conhecidasJuntas = new Map();
    for (const [k, v] of empresasConhecidas) if (!conhecidasJuntas.has(k.replace(/ /g, ''))) conhecidasJuntas.set(k.replace(/ /g, ''), v.empresa);
    // Empresa só pelo e-mail: "bancoazul.com.br" vira "Banco Azul" se essa empresa já existe (no mapa ou no arquivo).
    const empresaPeloEmail = (d) => {
      if (empresaPorDominio.has(d)) return empresaPorDominio.get(d);
      const base = empresaDoDominio(d);
      const k = juntas(base);
      return conhecidasJuntas.get(k) || doArquivoJuntas.get(k) || base;
    };

    const resolveEmpresa = (bruta, doArquivo) => {
      const k = chaveEmpresa(bruta);
      if (apelidos.has(k)) return apelidos.get(k);
      if (empresasConhecidas.has(k)) return empresasConhecidas.get(k).empresa;
      if (doArquivo.has(k)) return doArquivo.get(k);
      const nome = empresaExibicao(bruta);
      doArquivo.set(k, nome);
      return nome;
    };

    const ignoradas = { vazias: 0, exemplo: 0, semEmpresa: 0, capgemini: 0, semEvento: 0, semData: 0, repetidas: 0, leiturasRepetidas: 0, jaExistiam: 0 };
    const empresasDoArquivo = new Map();
    const eventosDoArquivo = new Map();
    const setorInformado = new Map();
    const muInformado = new Map();
    const assinaturas = new Set();
    const brutas = [];

    for (const linha of tabela) {
      if (!linha || linha.every((c) => limpa(c) === '')) { ignoradas.vazias += 1; continue; }
      const assinatura = linha.map((c) => chave(c)).join('\u0001');
      if (assinaturas.has(assinatura)) { ignoradas.repetidas += 1; continue; }
      assinaturas.add(assinatura);
      const obs = texto(linha, 'observacoes');
      const origemLinha = normalizaOrigem(texto(linha, 'origem')) || origemPadrao;
      let empresaBruta = texto(linha, 'empresa');
      if (ehLinhaExemplo(empresaBruta, obs)) { ignoradas.exemplo += 1; continue; }
      const dom = dominioCorporativo(texto(linha, 'email'));
      if (naoEEmpresa(empresaBruta)) empresaBruta = '';
      if (!empresaBruta && dom) empresaBruta = empresaPeloEmail(dom);
      if (!empresaBruta) { ignoradas.semEmpresa += 1; continue; }
      if (ehCapgemini(empresaBruta, dom)) { ignoradas.capgemini += 1; continue; }
      const empresa = resolveEmpresa(empresaBruta, empresasDoArquivo);

      const eventoBruto = texto(linha, 'evento') || eventoPadrao;
      if (!eventoBruto) { ignoradas.semEvento += 1; continue; }
      const ke = chave(eventoBruto);
      const conhecido = eventosConhecidos.get(ke);
      const evento = conhecido ? conhecido.evento : (eventosDoArquivo.get(ke) || limpa(eventoBruto));
      // Se a planilha só tem o ano e o evento já tem a data certa (no mapa ou na lista de eventos), usa a data certa.
      let data = dataISO(celula(linha, 'data'));
      if (conhecido && conhecido.data && !semDia(conhecido.data) && (!data || (semDia(data) && anoDe(data) === anoDe(conhecido.data)))) data = conhecido.data;
      if (!data) data = dataPadrao;
      if (!data) { ignoradas.semData += 1; continue; }
      if (!eventosDoArquivo.has(ke)) eventosDoArquivo.set(ke, evento);

      const kc = chaveEmpresa(empresa);
      const setorBruto = normalizaSetor(texto(linha, 'setor'));
      if (setorBruto && setorBruto !== SEM_SETOR && !setorInformado.has(kc)) setorInformado.set(kc, setorBruto);
      const mu = normalizaMU(texto(linha, 'mu'));
      if (mu && !muInformado.has(kc)) muInformado.set(kc, mu);

      const nome = capitaliza([texto(linha, 'nome'), texto(linha, 'sobrenome')].filter(Boolean).join(' '));
      const cargo = capitaliza(texto(linha, 'cargo'));
      brutas.push({
        evento,
        data_evento: data,
        empresa,
        mu,
        nome: nome || null,
        cargo: cargo || null,
        grade: normalizaGrade(texto(linha, 'grade'), cargo),
        interacao: tipoDaLinha(texto(linha, 'interacao'), origemLinha === ORIGEM_SCAN),
        observacoes: obs ? obs.slice(0, 500) : null,
        lista: lista || null,
        origem: origemLinha,
      });
    }

    // 2ª passada: setor e MU de cada empresa (o informado, o que já existe ou um palpite pelo nome).
    const setorFinal = new Map();
    const setoresParaAtualizar = [];
    for (const l of brutas) {
      const kc = chaveEmpresa(l.empresa);
      if (setorFinal.has(kc)) continue;
      const conhecida = empresasConhecidas.get(kc);
      let setor;
      if (conhecida && conhecida.setor && conhecida.setor !== SEM_SETOR) setor = conhecida.setor;
      else {
        setor = setorInformado.get(kc) || inferirSetor(l.empresa);
        if (conhecida && setor !== SEM_SETOR) setoresParaAtualizar.push({ empresa: conhecida.empresa, setor });
      }
      setorFinal.set(kc, setor);
    }

    // Na mesma planilha, linhas só com o ano ganham a data cheia do mesmo evento, se outra linha tiver.
    const dataCheia = new Map();
    for (const l of brutas) if (!semDia(l.data_evento)) dataCheia.set(`${chave(l.evento)}\u0000${anoDe(l.data_evento)}`, l.data_evento);
    for (const l of brutas) {
      const k = `${chave(l.evento)}\u0000${anoDe(l.data_evento)}`;
      if (semDia(l.data_evento) && dataCheia.has(k)) l.data_evento = dataCheia.get(k);
    }

    // No scan de crachá, a mesma pessoa lida de novo no mesmo dia e no mesmo lugar não conta outra vez.
    const vistas = new Set();
    const unicas = brutas.filter((l) => {
      if (!ehScan(l) || !limpa(l.nome)) return true;
      const k = chaveLeitura(l);
      if (vistas.has(k)) { ignoradas.leiturasRepetidas += 1; return false; }
      vistas.add(k);
      return true;
    });

    // 3ª passada: o que já está no mapa não entra de novo (conta quantas vezes cada interação já existe).
    const restantes = new Map(contagemExistente);
    const linhas = [];
    for (const l of unicas) {
      const kc = chaveEmpresa(l.empresa);
      const conhecida = empresasConhecidas.get(kc);
      const pronta = { ...l, setor: setorFinal.get(kc) || SEM_SETOR, mu: l.mu || muInformado.get(kc) || (conhecida && conhecida.mu) || null };
      if (ehScan(pronta) && limpa(pronta.nome)) {
        if (leiturasExistentes.has(chaveLeitura(pronta))) { ignoradas.jaExistiam += 1; continue; }
        linhas.push(pronta);
        continue;
      }
      const k = chaveLinha(pronta);
      const n = restantes.get(k) || 0;
      if (n > 0) { restantes.set(k, n - 1); ignoradas.jaExistiam += 1; continue; }
      linhas.push(pronta);
    }

    // Para quantas empresas esta é a primeira interação do ano no mapa.
    const primeiras = new Map();
    for (const l of linhas) {
      const ano = anoDe(l.data_evento);
      const anos = anosPorEmpresa.get(chaveEmpresa(l.empresa));
      if (anos && anos.has(ano)) continue;
      if (!primeiras.has(ano)) primeiras.set(ano, new Set());
      primeiras.get(ano).add(l.empresa);
    }
    const primeirasDoAno = [...primeiras.entries()].map(([ano, conjunto]) => ({ ano, empresas: conjunto.size })).sort((a, b) => a.ano.localeCompare(b.ano));
    const empresasNovas = [...new Set(linhas.map((l) => l.empresa))].filter((e) => !empresasConhecidas.has(chaveEmpresa(e)));
    const eventos = [...new Set(linhas.map((l) => `${l.evento}\u0000${l.data_evento}`))].map((txt) => {
      const [evento, data] = txt.split('\u0000');
      return { evento, data, linhas: linhas.filter((l) => l.evento === evento && l.data_evento === data).length };
    });
    return { linhas, ignoradas, empresasNovas, primeirasDoAno, eventos, setoresParaAtualizar };
  };

  /*
   * Corrige um campo de uma linha que já está no mapa (edição na planilha do site).
   * contexto: { existentes, apelidos, eventosExtras }.
   * Devolve { mudancas, propagar, erro }: "mudancas" vale só para esta linha;
   * "propagar" (MU e setor) vale para todas as linhas da mesma empresa.
   */
  const ajustaCampo = (linha, campo, bruto, contexto = {}) => {
    const valor = limpa(bruto);
    const existentes = contexto.existentes || [];
    const ok = (mudancas, propagar = null) => ({ mudancas, propagar, erro: '' });
    const falha = (erro) => ({ mudancas: {}, propagar: null, erro });
    if (campo === 'evento') {
      if (!valor) return falha('O evento não pode ficar vazio.');
      const k = chave(valor);
      const doMapa = existentes.find((l) => l.id !== linha.id && chave(l.evento) === k);
      const sugerido = (contexto.eventosExtras || []).find((e) => chave(e.evento) === k);
      return ok({ evento: doMapa ? doMapa.evento : (sugerido ? sugerido.evento : valor) });
    }
    if (campo === 'data_evento') {
      const data = dataISO(valor);
      if (!data) return falha('Data inválida. Use 24/08/2026 ou só o ano (2026).');
      return ok({ data_evento: data });
    }
    if (campo === 'empresa') {
      if (!valor) return falha('A empresa não pode ficar vazia.');
      if (ehCapgemini(valor, '')) return falha('Pessoas da própria Capgemini não entram no mapa.');
      const k = chaveEmpresa(valor);
      const apelido = (contexto.apelidos || []).find((a) => a.apelido === k);
      const conhecida = existentes.find((l) => l.id !== linha.id && chaveEmpresa(l.empresa) === k);
      const empresa = apelido ? apelido.empresa : (conhecida ? conhecida.empresa : empresaExibicao(valor));
      const mudancas = { empresa };
      const daEmpresa = existentes.filter((l) => l.id !== linha.id && l.empresa === empresa);
      const setor = (daEmpresa.find((l) => l.setor && l.setor !== SEM_SETOR) || {}).setor;
      const mu = (daEmpresa.find((l) => limpa(l.mu)) || {}).mu;
      if (setor) mudancas.setor = setor;
      else if (!linha.setor || linha.setor === SEM_SETOR) mudancas.setor = inferirSetor(empresa);
      if (mu) mudancas.mu = mu;
      return ok(mudancas);
    }
    if (campo === 'mu') {
      const mu = normalizaMU(valor) || null;
      return ok({ mu }, { mu });
    }
    if (campo === 'setor') {
      const setor = normalizaSetor(valor) || inferirSetor(linha.empresa);
      return ok({ setor }, { setor });
    }
    if (campo === 'nome') return ok({ nome: capitaliza(valor) || null });
    if (campo === 'cargo') {
      const cargo = capitaliza(valor) || null;
      const mudancas = { cargo };
      const atual = limpa(linha.grade);
      // Se a grade tinha vindo do cargo antigo, acompanha o cargo novo.
      if (atual && atual !== SEM_GRADE && atual === inferirGrade(linha.cargo)) mudancas.grade = inferirGrade(cargo) || null;
      else if (atual === SEM_GRADE) mudancas.grade = inferirGrade(cargo) || SEM_GRADE;
      return ok(mudancas);
    }
    if (campo === 'grade') return ok({ grade: valor ? normalizaGrade(valor, linha.cargo) : null });
    if (campo === 'interacao') return ok({ interacao: normalizaInteracao(valor) });
    if (campo === 'observacoes') return ok({ observacoes: valor ? valor.slice(0, 500) : null });
    return falha('Este campo não pode ser mudado aqui.');
  };

  /* ---------- Números do painel ---------- */

  const pessoa = (l) => `${chaveEmpresa(l.empresa)}|${chave(l.nome)}`;
  const dia = (l) => String(l.data_evento || '').slice(0, 10);

  const resumo = (linhas) => {
    const resumir = (setor, ls) => {
      const eventosPorEmpresa = new Map();
      for (const l of ls) {
        if (!eventosPorEmpresa.has(l.empresa)) eventosPorEmpresa.set(l.empresa, new Set());
        eventosPorEmpresa.get(l.empresa).add(l.evento);
      }
      const eventosPorPessoa = new Map();
      for (const l of ls) {
        if (!limpa(l.nome)) continue;
        const k = pessoa(l);
        if (!eventosPorPessoa.has(k)) eventosPorPessoa.set(k, new Set());
        eventosPorPessoa.get(k).add(l.evento);
      }
      return {
        setor,
        empresas: eventosPorEmpresa.size,
        recorrentes: [...eventosPorEmpresa.values()].filter((s) => s.size >= 2).length,
        pessoas: eventosPorPessoa.size,
        pessoas_recorrentes: [...eventosPorPessoa.values()].filter((s) => s.size >= 2).length,
        eventos: new Set(ls.map((l) => l.evento)).size,
      };
    };
    const setores = [...new Set(linhas.map((l) => l.setor || SEM_SETOR))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    return [resumir('Todos', linhas), ...setores.map((s) => resumir(s, linhas.filter((l) => (l.setor || SEM_SETOR) === s)))];
  };

  const cruzamentos = (linhas) => {
    const m = new Map();
    for (const l of linhas) {
      const k = `${l.empresa}\u0000${l.evento}`;
      if (!m.has(k)) m.set(k, { empresa: l.empresa, setor: l.setor || SEM_SETOR, evento: l.evento, data: dia(l), pessoas: new Set(), interacoes: new Set() });
      const c = m.get(k);
      if (dia(l) < c.data) c.data = dia(l);
      c.pessoas.add(pessoa(l));
      if (l.interacao) c.interacoes.add(l.interacao);
    }
    return [...m.values()].map((c) => ({ ...c, pessoas: c.pessoas.size, interacoes: [...c.interacoes] }));
  };

  const porEmpresa = (linhas) => {
    const m = new Map();
    for (const l of linhas) {
      if (!m.has(l.empresa)) m.set(l.empresa, { empresa: l.empresa, setor: l.setor || SEM_SETOR, mu: '', eventos: new Set(), pessoas: new Set(), datas: [], anos: new Set(), interacoes: 0 });
      const e = m.get(l.empresa);
      e.eventos.add(l.evento);
      if (limpa(l.nome)) e.pessoas.add(pessoa(l));
      e.datas.push(dia(l));
      e.anos.add(anoDe(dia(l)));
      e.interacoes += 1;
      if (!e.mu && limpa(l.mu)) e.mu = limpa(l.mu);
    }
    return [...m.values()].map((e) => {
      const datas = e.datas.sort();
      return {
        empresa: e.empresa, setor: e.setor, mu: e.mu, eventos: e.eventos.size, pessoas: e.pessoas.size, interacoes: e.interacoes,
        anos: [...e.anos].sort(), primeiro_contato: datas[0], ultimo_contato: datas[datas.length - 1],
      };
    });
  };

  // "Primeira interação do ano": a empresa ainda não tinha aparecido em outro evento do mesmo ano.
  const porEvento = (linhas) => {
    const estreia = new Map();
    for (const l of linhas) {
      const k = `${l.empresa}\u0000${anoDe(dia(l))}`;
      if (!estreia.has(k) || dia(l) < estreia.get(k)) estreia.set(k, dia(l));
    }
    const grupos = new Map();
    for (const l of linhas) {
      for (const setor of ['Todos', l.setor || SEM_SETOR]) {
        const k = `${setor}\u0000${l.evento}`;
        if (!grupos.has(k)) grupos.set(k, { setor, evento: l.evento, data: dia(l), empresas: new Set(), pessoas: new Set(), interacoes: 0 });
        const g = grupos.get(k);
        if (dia(l) < g.data) g.data = dia(l);
        g.empresas.add(l.empresa);
        if (limpa(l.nome)) g.pessoas.add(pessoa(l));
        g.interacoes += 1;
      }
    }
    return [...grupos.values()].map((g) => {
      const lista = [...g.empresas];
      const ano = anoDe(g.data);
      const ja = lista.filter((e) => estreia.get(`${e}\u0000${ano}`) < g.data).length;
      return {
        setor: g.setor, evento: g.evento, data: g.data, ano, empresas: lista.length, ja_no_ano: ja, primeira_do_ano: lista.length - ja,
        pessoas: g.pessoas.size, interacoes: g.interacoes,
      };
    });
  };

  // Uma linha por pessoa (nome + empresa): em quantos eventos e quantas vezes cruzou com a gente.
  const porPessoa = (linhas) => {
    const m = new Map();
    for (const l of linhas) {
      if (!limpa(l.nome)) continue;
      const k = pessoa(l);
      if (!m.has(k)) {
        m.set(k, { chave: k, nome: limpa(l.nome), empresa: l.empresa, setor: l.setor || SEM_SETOR, mu: '', cargo: '', dataCargo: '', grade: '', dataGrade: '',
          eventos: new Set(), vezes: 0, datas: [], anos: new Set() });
      }
      const p = m.get(k);
      p.eventos.add(l.evento);
      p.vezes += 1;
      p.datas.push(dia(l));
      p.anos.add(anoDe(dia(l)));
      if (!p.mu && limpa(l.mu)) p.mu = limpa(l.mu);
      if (limpa(l.cargo) && dia(l) >= p.dataCargo) { p.cargo = limpa(l.cargo); p.dataCargo = dia(l); }
      const g = gradeDaLinha(l);
      if (g !== SEM_GRADE && dia(l) >= p.dataGrade) { p.grade = g; p.dataGrade = dia(l); }
    }
    return [...m.values()].map((p) => {
      const datas = p.datas.sort();
      return {
        chave: p.chave, nome: p.nome, empresa: p.empresa, setor: p.setor, mu: p.mu, cargo: p.cargo, grade: p.grade || SEM_GRADE,
        eventos: p.eventos.size, vezes: p.vezes, anos: [...p.anos].sort(), primeiro_contato: datas[0], ultimo_contato: datas[datas.length - 1],
      };
    });
  };

  // Quantas pessoas em cada grade (cada pessoa conta uma vez, com a grade mais recente).
  const porGrade = (linhas) => {
    const contagem = new Map();
    for (const p of porPessoa(linhas)) contagem.set(p.grade, (contagem.get(p.grade) || 0) + 1);
    return [...contagem.entries()].map(([grade, pessoas]) => ({ grade, pessoas }))
      .sort((a, b) => posicaoGrade(a.grade) - posicaoGrade(b.grade) || a.grade.localeCompare(b.grade, 'pt-BR'));
  };

  // Tabela de grades: para cada empresa, quantas pessoas há em cada grade (cada pessoa conta uma vez).
  const gradesPorEmpresa = (linhas) => {
    const pessoas = porPessoa(linhas);
    const grades = [...new Set(pessoas.map((p) => p.grade))].sort((a, b) => posicaoGrade(a) - posicaoGrade(b) || a.localeCompare(b, 'pt-BR'));
    const porEmp = new Map();
    const totais = {};
    for (const p of pessoas) {
      if (!porEmp.has(p.empresa)) porEmp.set(p.empresa, { empresa: p.empresa, mu: p.mu, setor: p.setor, total: 0, porGrade: {} });
      const e = porEmp.get(p.empresa);
      if (!e.mu && p.mu) e.mu = p.mu;
      e.total += 1;
      e.porGrade[p.grade] = (e.porGrade[p.grade] || 0) + 1;
      totais[p.grade] = (totais[p.grade] || 0) + 1;
    }
    return { grades, empresas: [...porEmp.values()], totais, pessoas };
  };

  /* ---------- Scan de crachá ---------- */

  const ALTA_GESTAO = new Set(['C-Level', 'VP', 'Supex', 'Superintendente', 'Diretor']);
  const PARTICULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'di', 'del', 'van', 'von', 'jr', 'junior', 'filho', 'filha', 'neto', 'neta', 'sobrinho']);
  // Primeiro e último nome (sem "de", "da", "Júnior"…): acha a mesma pessoa quando uma lista traz o nome do meio e o crachá não.
  const chaveNomeSolto = (nome) => {
    const partes = chave(nome).split(' ').filter((p) => p && !PARTICULAS.has(p));
    if (!partes.length) return '';
    return partes.length === 1 ? partes[0] : `${partes[0]} ${partes[partes.length - 1]}`;
  };
  const pessoaSolta = (l) => `${chaveEmpresa(l.empresa)}|${chaveNomeSolto(l.nome)}`;

  /*
   * Números da aba de scan de crachá.
   * scans: as leituras (já filtradas); relacionamento: as outras linhas do mapa (convidados, almoços, reuniões…),
   * para dizer quem também se relaciona com a gente.
   */
  const porScan = (scans, relacionamento = []) => {
    const relEmpresa = new Map();
    const relPessoa = new Map();
    for (const l of relacionamento) {
      if (ehScan(l)) continue;
      const ke = chaveEmpresa(l.empresa);
      if (!relEmpresa.has(ke)) relEmpresa.set(ke, { nome: l.empresa, interacoes: 0, eventos: new Set(), anos: new Set() });
      const re = relEmpresa.get(ke);
      re.interacoes += 1;
      re.eventos.add(l.evento);
      re.anos.add(anoDe(dia(l)));
      if (!limpa(l.nome)) continue;
      const kp = pessoaSolta(l);
      if (!relPessoa.has(kp)) relPessoa.set(kp, []);
      relPessoa.get(kp).push({ evento: l.evento, data: dia(l), interacao: l.interacao || INTERACAO_PADRAO, chave: pessoa(l), nome: limpa(l.nome) });
    }

    const eventos = new Map();
    const tipos = new Map();
    const empresas = new Map();
    const pessoas = new Map();
    let semNome = 0;
    for (const l of scans) {
      const d = dia(l);
      const temNome = Boolean(limpa(l.nome));
      const kp = temNome ? pessoa(l) : `#${(semNome += 1)}`;
      const tipo = l.interacao || SCAN_PADRAO;
      if (!eventos.has(l.evento)) eventos.set(l.evento, { evento: l.evento, leituras: 0, pessoas: new Set(), empresas: new Set(), dias: new Map() });
      const ev = eventos.get(l.evento);
      ev.leituras += 1;
      ev.empresas.add(l.empresa);
      if (temNome) ev.pessoas.add(kp);
      // Pessoas contam pelo nome; leituras sem nome só entram no total de leituras e na empresa.
      if (!ev.dias.has(d)) ev.dias.set(d, new Set());
      if (temNome) ev.dias.get(d).add(kp);
      if (!tipos.has(tipo)) tipos.set(tipo, new Set());
      if (temNome) tipos.get(tipo).add(kp);

      if (!empresas.has(l.empresa)) empresas.set(l.empresa, { empresa: l.empresa, mu: '', setor: l.setor || SEM_SETOR, leituras: 0, pessoas: new Set(), eventos: new Set() });
      const e = empresas.get(l.empresa);
      e.leituras += 1;
      e.eventos.add(l.evento);
      if (!e.mu && limpa(l.mu)) e.mu = limpa(l.mu);
      if (!temNome) continue;
      e.pessoas.add(kp);

      if (!pessoas.has(kp)) {
        pessoas.set(kp, { chave: kp, solta: pessoaSolta(l), nome: limpa(l.nome), empresa: l.empresa, mu: '', setor: l.setor || SEM_SETOR, cargo: '', dataCargo: '',
          grade: '', dataGrade: '', leituras: 0, eventos: new Map(), datas: [] });
      }
      const p = pessoas.get(kp);
      p.leituras += 1;
      p.datas.push(d);
      if (!p.mu && limpa(l.mu)) p.mu = limpa(l.mu);
      if (limpa(l.cargo) && d >= p.dataCargo) { p.cargo = limpa(l.cargo); p.dataCargo = d; }
      const g = gradeDaLinha(l);
      if (g !== SEM_GRADE && d >= p.dataGrade) { p.grade = g; p.dataGrade = d; }
      if (!p.eventos.has(l.evento)) p.eventos.set(l.evento, { evento: l.evento, dias: new Set(), tipos: new Set() });
      const pe = p.eventos.get(l.evento);
      pe.dias.add(d);
      pe.tipos.add(tipo);
    }

    const listaPessoas = [...pessoas.values()].map((p) => {
      const datas = p.datas.sort();
      const rel = (relPessoa.get(p.solta) || []).slice().sort((a, b) => b.data.localeCompare(a.data) || a.evento.localeCompare(b.evento, 'pt-BR'));
      const evs = [...p.eventos.values()].map((x) => ({ evento: x.evento, dias: [...x.dias].sort(), tipos: [...x.tipos] }))
        .sort((a, b) => a.dias[0].localeCompare(b.dias[0]) || a.evento.localeCompare(b.evento, 'pt-BR'));
      return {
        chave: p.chave, nome: p.nome, empresa: p.empresa, mu: p.mu, setor: p.setor, cargo: p.cargo, grade: p.grade || SEM_GRADE, leituras: p.leituras,
        eventos: evs, primeira: datas[0], ultima: datas[datas.length - 1], relacionamento: rel,
      };
    });
    const altaPorEmpresa = new Map();
    for (const p of listaPessoas) if (ALTA_GESTAO.has(p.grade)) altaPorEmpresa.set(p.empresa, (altaPorEmpresa.get(p.empresa) || 0) + 1);
    const listaEmpresas = [...empresas.values()].map((e) => {
      const re = relEmpresa.get(chaveEmpresa(e.empresa));
      return {
        empresa: e.empresa, mu: e.mu, setor: e.setor, leituras: e.leituras, pessoas: e.pessoas.size, alta: altaPorEmpresa.get(e.empresa) || 0, eventos: [...e.eventos],
        relacionamento: re ? { nome: re.nome, interacoes: re.interacoes, eventos: [...re.eventos], anos: [...re.anos].filter(Boolean).sort() } : null,
      };
    });
    const contaGrades = new Map();
    for (const p of listaPessoas) contaGrades.set(p.grade, (contaGrades.get(p.grade) || 0) + 1);

    return {
      leituras: scans.length,
      pessoas: listaPessoas.length,
      empresas: listaEmpresas.length,
      alta: listaPessoas.filter((p) => ALTA_GESTAO.has(p.grade)).length,
      empresasComRelacionamento: listaEmpresas.filter((e) => e.relacionamento).length,
      pessoasComRelacionamento: listaPessoas.filter((p) => p.relacionamento.length).length,
      eventos: [...eventos.values()].map((ev) => {
        const dias = [...ev.dias.entries()].map(([data, ps]) => ({ data, pessoas: ps.size })).sort((a, b) => a.data.localeCompare(b.data));
        return { evento: ev.evento, inicio: dias[0].data, fim: dias[dias.length - 1].data, leituras: ev.leituras, pessoas: ev.pessoas.size, empresas: ev.empresas.size, dias };
      }).sort((a, b) => a.inicio.localeCompare(b.inicio) || a.evento.localeCompare(b.evento, 'pt-BR')),
      tipos: [...tipos.entries()].map(([tipo, ps]) => ({ tipo, pessoas: ps.size })).sort((a, b) => b.pessoas - a.pessoas || a.tipo.localeCompare(b.tipo, 'pt-BR')),
      grades: [...contaGrades.entries()].map(([grade, n]) => ({ grade, pessoas: n }))
        .sort((a, b) => posicaoGrade(a.grade) - posicaoGrade(b.grade) || a.grade.localeCompare(b.grade, 'pt-BR')),
      listaEmpresas,
      listaPessoas,
    };
  };

  // Cada lista (ex.: "Compilado 2026") com os envios que já recebeu.
  const listas = (linhas) => {
    const m = new Map();
    for (const l of linhas) {
      const nome = nomeDaLista(l);
      if (!m.has(nome)) m.set(nome, { lista: nome, linhas: 0, eventos: new Set(), envios: new Map(), scans: 0 });
      const g = m.get(nome);
      g.linhas += 1;
      g.eventos.add(l.evento);
      if (ehScan(l)) g.scans += 1;
      if (!l.lote) continue;
      if (!g.envios.has(l.lote)) {
        g.envios.set(l.lote, { lote: l.lote, arquivo: l.arquivo || '', enviado_por: l.enviado_por || '', enviado_por_nome: l.enviado_por_nome || '',
          enviado_por_id: l.enviado_por_id || '', criado_em: l.criado_em || '', linhas: 0, scans: 0 });
      }
      const e = g.envios.get(l.lote);
      e.linhas += 1;
      if (ehScan(l)) e.scans += 1;
      if (l.criado_em && (!e.criado_em || l.criado_em < e.criado_em)) e.criado_em = l.criado_em;
    }
    return [...m.values()].map((g) => {
      const envios = [...g.envios.values()].sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)));
      return { lista: g.lista, linhas: g.linhas, eventos: [...g.eventos], envios, atualizada_em: envios.length ? envios[0].criado_em : '', scan: g.scans > 0 && g.scans === g.linhas, scans: g.scans };
    }).sort((a, b) => String(b.atualizada_em).localeCompare(String(a.atualizada_em)) || a.lista.localeCompare(b.lista, 'pt-BR'));
  };

  const lotes = (linhas) => {
    const m = new Map();
    for (const l of linhas) {
      if (!l.lote) continue;
      if (!m.has(l.lote)) {
        m.set(l.lote, {
          lote: l.lote, lista: nomeDaLista(l), arquivo: l.arquivo || '', enviado_por: l.enviado_por || '', enviado_por_nome: l.enviado_por_nome || '',
          enviado_por_id: l.enviado_por_id || '', criado_em: l.criado_em || '', linhas: 0, eventos: new Set(), scan: false, scans: 0,
        });
      }
      const g = m.get(l.lote);
      g.linhas += 1;
      g.eventos.add(l.evento);
      if (ehScan(l)) { g.scan = true; g.scans += 1; }
      if (l.criado_em && l.criado_em < g.criado_em) g.criado_em = l.criado_em;
    }
    return [...m.values()].map((g) => ({ ...g, eventos: [...g.eventos] })).sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)));
  };

  return {
    VERSAO, SEM_SETOR, SEM_MU, SEM_GRADE, SETORES, INTERACOES, INTERACAO_PADRAO, ORDEM_GRADES, CAMPOS,
    ORIGEM_PADRAO, ORIGEM_SCAN, ROTULO_ORIGEM, SCAN_PADRAO, ALTA_GESTAO, ehScan, normalizaOrigem, naoEEmpresa, chaveLeitura, chaveNomeSolto, porScan,
    inferirGrade, normalizaGrade, normalizaMU, posicaoGrade, gradeDaLinha, gradesPorEmpresa, anoDe, semDia, nomeDaLista, porGrade, listas,
    semAcento, limpa, chave, capitaliza, tiraSufixos, empresaExibicao, chaveEmpresa, ehCapgemini,
    dominio, dominioCorporativo, empresaDoDominio, normalizaSetor, inferirSetor, normalizaInteracao, dataISO,
    mapeiaColunas, achaCabecalho, lerCSV, lerTSV, uuidDe, ajustaCampo, chaveLinha, preparaLinhas,
    resumo, cruzamentos, porEmpresa, porEvento, porPessoa, lotes, chavePessoa: pessoa,
  };
});
