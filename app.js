/*
 * Mapa de cruzamentos: clientes × eventos
 * Lê e grava no Supabase e se atualiza sozinho quando alguém sobe uma lista.
 * Sem o config.js preenchido, mostra como ligar o site ao Supabase.
 */
(() => {
  'use strict';

  const R = window.Regras;
  const V = window.Visual;
  const P = window.Planilha;
  const cfg = window.CRUZ_CONFIG || {};
  const TABELA = 'cruz_interacoes';
  const TABELA_APELIDOS = 'cruz_apelidos';
  const VERSAO = '12';
  const COLUNAS_SEM_ORIGEM = 'id,evento,data_evento,empresa,setor,nome,cargo,interacao,observacoes,lote,arquivo,enviado_por,enviado_por_nome,enviado_por_id,criado_em,mu,grade,lista';
  const COLUNAS = `${COLUNAS_SEM_ORIGEM},origem`;

  // Sugestões de eventos (o site também usa os que já estão no banco).
  const EVENTOS_SUGERIDOS = [
    ['FEBRABAN Tech 2026', '2026-08-24'], ['CONAREC 2026', '2026-09-23'], ['Arcos', '2026-10-26'], ['BBDW 2026', '2026-10-27'],
    ['Innovation Day (Databricks)', '2026-11-04'], ['Almoço CQCS', '2026-11-04'], ["Rec'n'Play 2026", '2026-11-11'],
    ['Insurance Day', '2026-11-25'], ['NRF 2027', '2027-01-10'], ['MS AI Tour SP 2027', '2027-03-24'],
    ['SAP Now 2026', ''], ['ServiceNow Summit 2026', ''],
  ];

  // Cor de cada setor (as etiquetas e os filtros usam).
  const CORES_SETOR = {
    Bancos: '#0070AD', Seguros: '#6A4C93', Varejo: '#C2185B', Telecom: '#00838F', 'Saúde': '#2E7D32', Energia: '#A66300',
    'Indústria': '#546E7A', Governo: '#795548', Tecnologia: '#1565C0', 'Serviços': '#00897B', Outro: '#607D8B', 'Sem setor': '#8A94A6',
  };
  const PALETA = ['#0070AD', '#6A4C93', '#C2185B', '#00838F', '#2E7D32', '#A66300', '#546E7A', '#795548'];
  const corDoSetor = (setor) => {
    if (CORES_SETOR[setor]) return CORES_SETOR[setor];
    let h = 0;
    for (const c of String(setor)) h = (h * 31 + c.charCodeAt(0)) % 997;
    return PALETA[h % PALETA.length];
  };

  /* ---------- Utilidades ---------- */

  const $ = (seletor, raiz = document) => raiz.querySelector(seletor);
  const $$ = (seletor, raiz = document) => [...raiz.querySelectorAll(seletor)];
  const { el, fmtN, fmtData, plural, porNome } = V || {};
  const corDe = (valor) => corDoSetor(valor);
  const fmtQuando = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };
  // "diogo.a.ribeiro@capgemini.com" vira "Diogo A. Ribeiro"
  const nomeDoEmail = (email) => {
    const partes = String(email || '').split('@')[0].split(/[._-]+/).filter(Boolean);
    if (!partes.length) return String(email || '');
    return partes.map((p) => (p.length === 1 ? `${p.toUpperCase()}.` : p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())).join(' ');
  };
  const nomeDoUsuario = (u) => R.limpa((u && u.user_metadata && u.user_metadata.nome) || '') || nomeDoEmail(u && u.email);
  const quemEnviou = (l) => l.enviado_por_nome || (l.enviado_por ? nomeDoEmail(l.enviado_por) : '');
  const poucoMovimento = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const novoId = () => {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = Math.floor(Math.random() * 16);
      return (c === 'x' ? r : (r % 4) + 8).toString(16);
    });
  };
  const preencheSelect = (sel, opcoes, valor) => {
    sel.replaceChildren(...opcoes.map(([v, t]) => new Option(t, v)));
    sel.value = opcoes.some(([v]) => v === valor) ? valor : (opcoes[0] ? opcoes[0][0] : '');
  };
  const abreJanela = (dlg) => { if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', ''); };
  const fechaJanela = (dlg) => { if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open'); };

  let relogioAviso = 0;
  const avisa = (texto, tipo = 'ok') => {
    const a = $('#aviso');
    a.textContent = texto;
    a.dataset.tipo = tipo;
    a.hidden = false;
    clearTimeout(relogioAviso);
    relogioAviso = setTimeout(() => { a.hidden = true; }, tipo === 'erro' ? 10000 : 6000);
  };

  // O banco ainda não tem a coluna "origem" (falta rodar o banco.sql da versão 9).
  const faltaOrigem = (e) => {
    const m = `${(e && (e.message || e.details || e.hint)) || e || ''} ${(e && e.code) || ''}`;
    return /origem/i.test(m) && /does not exist|schema cache|could not find|42703|PGRST204/i.test(m);
  };

  const traduzErro = (e) => {
    const m = String((e && (e.message || e.error_description || e.msg)) || e || '');
    if (faltaOrigem(e)) return 'Falta atualizar o banco: no Supabase, abra o SQL Editor, cole o arquivo banco.sql novo e clique em Run. Depois aperte Ctrl + F5 aqui.';
    if (/invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
    if (/email not confirmed/i.test(m)) return 'Este usuário ainda não foi confirmado no Supabase (marque “Auto Confirm User” ao criar).';
    if (/failed to fetch|networkerror|load failed|network request failed/i.test(m)) return 'Sem conexão com o Supabase. Verifique a internet e o endereço colado no config.js.';
    if (/enviado_por_nome|enviado_por_id|column .* does not exist/i.test(m)) return 'O banco do Supabase está numa versão antiga. Rode o arquivo banco.sql novo no SQL Editor do Supabase.';
    if (/does not exist|could not find the table|schema cache/i.test(m)) return 'As tabelas ainda não existem no Supabase. Rode o arquivo banco.sql no SQL Editor.';
    if (/row-level security|permission denied|not allowed|42501/i.test(m)) return 'Sem permissão. Saia, entre de novo e confira se o banco.sql foi rodado inteiro.';
    if (/invalid api key|no api key|apikey/i.test(m)) return 'A chave do config.js está errada. Copie de novo a chave publishable no Supabase.';
    if (/jwt|token/i.test(m)) return 'Sua sessão expirou. Saia e entre de novo.';
    return m || 'Erro desconhecido.';
  };

  /* ---------- Estado ---------- */

  const estado = {
    usuario: null,
    nome: '',
    linhas: [],
    apelidos: [],
    calc: null,
    ano: 'Todos',
    mu: 'Todas',
    setor: 'Todos',
    evento: '',
    aba: 'mapa',
    tabela: { sel: { empresa: '', grade: '' }, ordem: { campo: 'total', direcao: -1 }, busca: '' },
    planilha: { busca: '', soMinhas: false, origem: 'todas', ordem: { campo: 'criado_em', direcao: -1 }, limite: 200 },
    scan: { evento: '', tipo: '', grade: '', visao: 'pessoas', busca: '', soRelacionamento: false, limite: 100 },
    visao: 'empresas',
    empresa: '',
    pessoa: '',
    busca: '',
    limiteMapa: 60,
    semOrigem: false,
    aoVivo: 'conectando',
    online: 1,
  };
  let sb = null;
  let canal = null;

  const mostraTela = (nome) => { $$('.tela').forEach((t) => { t.hidden = t.id !== `tela-${nome}`; }); };

  /* ---------- Início, login e saída ---------- */

  function colocaIcones() {
    $$('[data-icone]').forEach((alvo) => {
      if (alvo.querySelector('svg')) return;
      alvo.prepend(V.icone(alvo.dataset.icone));
    });
  }

  const mostraErro = (texto) => {
    const alvo = $('#erro-texto');
    if (alvo) alvo.textContent = texto;
    mostraTela('erro');
  };

  async function iniciar() {
    const meta = document.querySelector('meta[name="versao-site"]');
    if (!R || !V || !P) { mostraErro('Os arquivos regras.js, visual.js e planilha.js precisam estar na mesma pasta do site. Suba de novo todos os arquivos do zip no GitHub e aperte Ctrl + F5.'); return; }
    if (!meta || meta.content !== VERSAO || R.VERSAO !== VERSAO || V.VERSAO !== VERSAO || P.VERSAO !== VERSAO || !$('#conteudo-scan')) {
      mostraErro('Os arquivos do site estão misturados: alguns são de uma versão antiga. Suba de novo todos os arquivos do zip no GitHub (incluindo o index.html) e depois aperte Ctrl + F5 nesta página.');
      return;
    }
    colocaIcones();
    ligaEventos();
    preparaPlanilha();
    estado.aba = abaDoHash();
    const logo = $('#logo');
    if (logo) {
      const mostraLogo = () => { if (logo.naturalWidth > 0) logo.hidden = false; };
      logo.addEventListener('load', mostraLogo);
      if (logo.complete) mostraLogo();
    }
    const url = String(cfg.supabaseUrl || '').trim().replace(/\/+$/, '');
    const chave = String(cfg.supabaseKey || '').trim();
    const configurado = /^https:\/\/[^/]+$/.test(url) && chave.length >= 20 && !/COLE_AQUI/.test(url + chave);
    if (!configurado) { mostraTela('config'); return; }
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      $('#erro-texto').textContent = 'O arquivo supabase.js precisa estar na mesma pasta do site. Confira se ele subiu para o GitHub e recarregue a página.';
      mostraTela('erro');
      return;
    }
    sb = window.supabase.createClient(url, chave);
    sb.auth.onAuthStateChange((evento) => { if (evento === 'SIGNED_OUT') setTimeout(saiu, 0); });
    try {
      const { data } = await sb.auth.getSession();
      if (data && data.session) await entrar(data.session.user);
      else mostraTela('login');
    } catch (e) {
      mostraTela('login');
    }
  }

  async function entrar(usuario) {
    estado.usuario = usuario;
    estado.nome = nomeDoUsuario(usuario);
    $('#perfil-nome').textContent = estado.nome || 'Meu perfil';
    mostraTela('app');
    desenhaStatus();
    try { await recarregar(); } finally { conectaTempoReal(); }
  }

  function saiu() {
    if (canal && sb) { sb.removeChannel(canal); canal = null; }
    estado.usuario = null;
    estado.nome = '';
    estado.linhas = [];
    estado.apelidos = [];
    estado.calc = null;
    mostraTela('login');
  }

  async function fazLogin(ev) {
    ev.preventDefault();
    const email = $('#login-email').value.trim();
    const senha = $('#login-senha').value;
    const erro = $('#login-erro');
    const botao = $('#botao-entrar');
    erro.hidden = true;
    if (!email || !senha) { erro.textContent = 'Preencha o e-mail e a senha.'; erro.hidden = false; return; }
    botao.disabled = true;
    botao.textContent = 'Entrando…';
    try {
      const { data, error } = await sb.auth.signInWithPassword({ email, password: senha });
      if (error) throw error;
      $('#login-senha').value = '';
      await entrar(data.user);
    } catch (e) {
      erro.textContent = traduzErro(e);
      erro.hidden = false;
    } finally {
      botao.disabled = false;
      botao.textContent = 'Entrar';
    }
  }

  /* ---------- Dados e tempo real ---------- */

  async function buscaTudo(tabela, colunas, ordem) {
    const passo = 1000;
    const todas = [];
    for (let de = 0; ; de += passo) {
      const { data, error } = await sb.from(tabela).select(colunas).order(ordem, { ascending: true }).range(de, de + passo - 1);
      if (error) throw error;
      todas.push(...(data || []));
      if (!data || data.length < passo) break;
    }
    return todas;
  }

  // Se o banco ainda não tem a coluna "origem", lê sem ela: o site funciona e avisa que falta rodar o banco.sql.
  async function buscaLinhas() {
    try {
      const linhas = await buscaTudo(TABELA, COLUNAS, 'id');
      estado.semOrigem = false;
      return linhas;
    } catch (e) {
      if (!faltaOrigem(e)) throw e;
      estado.semOrigem = true;
      return buscaTudo(TABELA, COLUNAS_SEM_ORIGEM, 'id');
    }
  }
  // Tira a coluna "origem" do que vai ser gravado enquanto o banco não tem essa coluna.
  const paraGravar = (registro) => {
    if (!estado.semOrigem) return registro;
    const { origem, ...resto } = registro;
    return resto;
  };

  let recarregando = false;
  let recarregarDeNovo = false;
  async function recarregar() {
    if (!sb || !estado.usuario) return;
    if (recarregando) { recarregarDeNovo = true; return; }
    recarregando = true;
    try {
      const [linhas, apelidos] = await Promise.all([
        buscaLinhas(),
        buscaTudo(TABELA_APELIDOS, 'apelido,empresa', 'apelido'),
      ]);
      estado.linhas = linhas;
      estado.apelidos = apelidos;
    } catch (e) {
      avisa(`Não deu para carregar os dados. ${traduzErro(e)}`, 'erro');
    } finally {
      try {
        calcula();
        desenhaTudo();
      } catch (e) {
        avisa('Algo deu errado ao montar a tela. Aperte Ctrl + F5 para recarregar.', 'erro');
      }
      recarregando = false;
      if (recarregarDeNovo) { recarregarDeNovo = false; recarregar(); }
    }
  }

  let relogioRecarga = 0;
  const agendaRecarga = () => { clearTimeout(relogioRecarga); relogioRecarga = setTimeout(recarregar, 700); };

  let novasDeOutros = [];
  let relogioNovas = 0;
  const avisaNovas = () => {
    clearTimeout(relogioNovas);
    relogioNovas = setTimeout(() => {
      if (!novasDeOutros.length) return;
      const quem = [...new Set(novasDeOutros.map(quemEnviou).filter(Boolean))];
      const deQuem = quem.length ? quem.join(', ') : 'Alguém do time';
      const eventos = [...new Set(novasDeOutros.map((l) => l.evento).filter(Boolean))];
      const lista = eventos.length > 3 ? `${eventos.slice(0, 3).join(', ')} e outros` : eventos.join(', ');
      if (novasDeOutros.every(R.ehScan)) {
        avisa(`${deQuem} subiu ${plural(novasDeOutros.length, 'leitura de scan de crachá', 'leituras de scan de crachá')} (${lista}).`);
      } else if (novasDeOutros.length === 1) {
        const l = novasDeOutros[0];
        avisa(`${deQuem} incluiu ${l.nome || 'uma pessoa'} (${l.empresa}) no ${l.evento}.`);
      } else {
        avisa(`${deQuem} incluiu ${plural(novasDeOutros.length, 'interação', 'interações')} (${lista}).`);
      }
      novasDeOutros = [];
    }, 1500);
  };

  function conectaTempoReal() {
    if (canal) sb.removeChannel(canal);
    estado.aoVivo = 'conectando';
    desenhaStatus();
    canal = sb.channel('cruzamentos-ao-vivo', { config: { presence: { key: estado.usuario.id } } });
    canal
      .on('postgres_changes', { event: '*', schema: 'public', table: TABELA }, (msg) => {
        if (msg && msg.eventType === 'INSERT' && msg.new && msg.new.enviado_por_id !== (estado.usuario && estado.usuario.id)) {
          novasDeOutros.push(msg.new);
          avisaNovas();
        }
        agendaRecarga();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: TABELA_APELIDOS }, agendaRecarga)
      .on('presence', { event: 'sync' }, () => {
        estado.online = Math.max(1, Object.keys(canal.presenceState()).length);
        desenhaStatus();
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          estado.aoVivo = 'ok';
          desenhaStatus();
          try { await canal.track({ email: estado.usuario.email, desde: new Date().toISOString() }); } catch (e) { /* presença é opcional */ }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          estado.aoVivo = 'falhou';
          desenhaStatus();
        }
      });
  }

  function desenhaStatus() {
    const caixa = $('#ao-vivo');
    const texto = $('#ao-vivo-texto');
    caixa.dataset.estado = estado.aoVivo;
    if (estado.aoVivo === 'ok') texto.textContent = estado.online > 1 ? `Ao vivo: ${plural(estado.online, 'pessoa', 'pessoas')} online` : 'Ao vivo';
    else if (estado.aoVivo === 'conectando') texto.textContent = 'Conectando…';
    else texto.textContent = 'Reconectando…';
  }

  /* ---------- Filtros e cálculos ---------- */

  const anoDaLinha = (l) => R.anoDe(l.data_evento);
  const muDaLinha = (l) => R.limpa(l.mu) || R.SEM_MU;
  const setorDaLinha = (l) => l.setor || R.SEM_SETOR;
  const origemDaLinha = (l) => (R.ehScan(l) ? R.ORIGEM_SCAN : R.ORIGEM_PADRAO);
  // Scan de crachá fica separado: o mapa e as grades mostram só relacionamento; a aba de scan mostra só as leituras de crachá.
  const origemEfetiva = () => (estado.aba === 'scan' ? R.ORIGEM_SCAN : R.ORIGEM_PADRAO);
  const doLado = (l) => origemDaLinha(l) === origemEfetiva();

  // Linhas que passam pelos filtros. "ignorar" deixa um filtro de fora, para contar as opções dele.
  const filtradas = (ignorar = '') => estado.linhas.filter((l) => doLado(l)
    && (ignorar === 'ano' || estado.ano === 'Todos' || anoDaLinha(l) === estado.ano)
    && (ignorar === 'mu' || estado.mu === 'Todas' || muDaLinha(l) === estado.mu)
    && (ignorar === 'setor' || estado.setor === 'Todos' || setorDaLinha(l) === estado.setor));

  const empresasPor = (linhas, chaveDe) => {
    const m = new Map();
    for (const l of linhas) {
      const k = chaveDe(l);
      if (!m.has(k)) m.set(k, new Set());
      m.get(k).add(l.empresa);
    }
    return m;
  };

  function calcula() {
    // "todas": as linhas do lado que está na tela (relacionamento no mapa e nas grades, scan na aba de scan).
    const todas = estado.linhas.filter(doLado);
    const anos = [...new Set(todas.map(anoDaLinha))].filter(Boolean).sort();
    const temMU = todas.some((l) => R.limpa(l.mu));
    const temScan = estado.linhas.some(R.ehScan);
    if (estado.ano !== 'Todos' && !anos.includes(estado.ano)) estado.ano = 'Todos';
    if (estado.mu !== 'Todas' && !todas.some((l) => muDaLinha(l) === estado.mu)) estado.mu = 'Todas';
    if (estado.setor !== 'Todos' && !todas.some((l) => setorDaLinha(l) === estado.setor)) estado.setor = 'Todos';
    const visiveis = filtradas();

    const anosEmpresa = new Map();
    const anosPessoa = new Map();
    for (const l of todas) {
      const ano = anoDaLinha(l);
      if (!anosEmpresa.has(l.empresa)) anosEmpresa.set(l.empresa, new Set());
      anosEmpresa.get(l.empresa).add(ano);
      if (!R.limpa(l.nome)) continue;
      const k = R.chavePessoa(l);
      if (!anosPessoa.has(k)) anosPessoa.set(k, new Set());
      anosPessoa.get(k).add(ano);
    }
    // Com um ano escolhido, mostra em quais outros anos a empresa ou a pessoa também interagiu.
    const outros = (mapa, k) => (estado.ano === 'Todos' ? [] : [...(mapa.get(k) || [])].filter((a) => a && a !== estado.ano).sort());

    const eventosPorEmpresa = new Map();
    const eventosPorPessoa = new Map();
    const nomesPorEmpresa = new Map();
    const guarda = (mapa, k, l) => {
      if (!mapa.has(k)) mapa.set(k, new Map());
      if (!mapa.get(k).has(l.evento)) mapa.get(k).set(l.evento, { evento: l.evento, data: String(l.data_evento || '').slice(0, 10) });
    };
    for (const l of visiveis) {
      guarda(eventosPorEmpresa, l.empresa, l);
      if (!R.limpa(l.nome)) continue;
      guarda(eventosPorPessoa, R.chavePessoa(l), l);
      nomesPorEmpresa.set(l.empresa, `${nomesPorEmpresa.get(l.empresa) || ''} ${l.nome}`);
    }
    const ordena = (mapa) => {
      for (const [k, m] of mapa) mapa.set(k, [...m.values()].sort((a, b) => a.data.localeCompare(b.data) || porNome(a.evento, b.evento)));
      return mapa;
    };

    const resumo = R.resumo(visiveis)[0] || { empresas: 0, recorrentes: 0, pessoas: 0, pessoas_recorrentes: 0, eventos: 0 };
    estado.calc = {
      anos,
      temMU,
      temScan,
      visiveis,
      resumo,
      totalEventos: new Set(visiveis.map((l) => l.evento)).size,
      empresas: R.porEmpresa(visiveis).map((e) => ({ ...e, outrosAnos: outros(anosEmpresa, e.empresa) })),
      pessoas: R.porPessoa(visiveis).map((p) => ({ ...p, outrosAnos: outros(anosPessoa, p.chave) })),
      eventosPorEmpresa: ordena(eventosPorEmpresa),
      eventosPorPessoa: ordena(eventosPorPessoa),
      nomesPorEmpresa,
      porEvento: R.porEvento(visiveis).filter((e) => e.setor === 'Todos'),
      grades: R.porGrade(visiveis),
      tabelaGrades: R.gradesPorEmpresa(visiveis),
      opAno: empresasPor(filtradas('ano'), anoDaLinha),
      opMu: empresasPor(filtradas('mu'), muDaLinha),
      opSetor: empresasPor(filtradas('setor'), setorDaLinha),
      // Todas as empresas e pessoas (para Gerenciar listas e a Planilha) e só as do mapa (para as histórias).
      empresasTodas: R.porEmpresa(estado.linhas),
      pessoasTodas: R.porPessoa(estado.linhas),
      empresasMapa: R.porEmpresa(todas),
      pessoasMapa: R.porPessoa(todas),
      lotes: R.lotes(estado.linhas),
      listas: R.listas(estado.linhas),
    };
    if (estado.aba !== 'scan') {
      if (estado.empresa && !estado.calc.empresasMapa.some((e) => e.empresa === estado.empresa)) estado.empresa = '';
      if (estado.pessoa && !estado.calc.pessoasMapa.some((p) => p.chave === estado.pessoa)) estado.pessoa = '';
      if (estado.evento && !estado.calc.porEvento.some((e) => e.evento === estado.evento)) estado.evento = '';
    }
  }

  const setorDaEmpresa = (empresa) => (estado.calc.empresasTodas.find((e) => e.empresa === empresa) || {}).setor || R.SEM_SETOR;
  const LIMITE_MAPA = 60;
  const refaz = () => { estado.limiteMapa = LIMITE_MAPA; estado.scan.limite = 100; calcula(); desenhaTudo(); };

  /* ---------- Desenho ---------- */

  function desenhaTudo() {
    if (!estado.calc) calcula();
    const temDados = estado.linhas.length > 0;
    const naPlanilha = estado.aba === 'planilha';
    const naScan = estado.aba === 'scan';
    $('#faixa-banco').hidden = !estado.semOrigem;
    $('#vazio').hidden = temDados || naPlanilha || naScan;
    $('#painel').hidden = !temDados && !naPlanilha && !naScan;
    if (!temDados && !naPlanilha && !naScan) return;
    desenhaAbas();
    if (naPlanilha) { desenhaPlanilha(); return; }
    desenhaFiltros();
    if (naScan) { desenhaAbaScan(); return; }
    desenhaNumeros();
    if (estado.aba === 'grades') desenhaAbaGrades();
    else {
      desenhaEventos();
      desenhaGrades();
      desenhaLista();
    }
  }

  /* ---------- Abas: mapa, planilha, grades por empresa e scan de crachá ---------- */

  const HASH_DA_ABA = { mapa: '', planilha: '#planilha', grades: '#grades', scan: '#scan' };
  const abaDoHash = () => ({ '#planilha': 'planilha', '#grades': 'grades', '#scan': 'scan' }[window.location.hash] || 'mapa');

  function desenhaAbas() {
    $('#painel').dataset.aba = estado.aba;
    $('#conteudo-mapa').hidden = estado.aba !== 'mapa';
    $('#conteudo-grades').hidden = estado.aba !== 'grades';
    $('#conteudo-planilha').hidden = estado.aba !== 'planilha';
    $('#conteudo-scan').hidden = estado.aba !== 'scan';
    $$('.aba').forEach((b) => {
      const ativa = b.dataset.aba === estado.aba;
      b.classList.toggle('is-ativa', ativa);
      b.setAttribute('aria-selected', String(ativa));
    });
  }

  function trocaAba(aba) {
    const antes = estado.aba;
    estado.aba = HASH_DA_ABA[aba] === undefined ? 'mapa' : aba;
    const hash = HASH_DA_ABA[estado.aba];
    if (window.location.hash !== hash) {
      try { window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`); } catch (e) { /* endereço sem histórico */ }
    }
    // Entrar ou sair da aba de scan muda quais linhas contam (lá só entram as leituras de crachá).
    if ((antes === 'scan') !== (estado.aba === 'scan')) calcula();
    desenhaTudo();
  }

  const irParaPessoa = (chave) => { trocaAba('mapa'); abrePessoa(chave); };
  const irParaEmpresa = (empresa) => { trocaAba('mapa'); abreEmpresa(empresa); };

  function desenhaAbaGrades() {
    const t = estado.calc.tabelaGrades;
    const { sel, ordem } = estado.tabela;
    const busca = R.chave(estado.tabela.busca);
    if (sel.grade && !t.grades.includes(sel.grade)) sel.grade = '';
    if (sel.empresa && !t.empresas.some((e) => e.empresa === sel.empresa)) sel.empresa = '';
    const valor = (e) => {
      if (ordem.campo === 'empresa') return e.empresa;
      if (ordem.campo.startsWith('grade:')) return e.porGrade[ordem.campo.slice(6)] || 0;
      return e.total;
    };
    const empresas = t.empresas
      .filter((e) => !busca || R.chave(`${e.empresa} ${e.mu}`).includes(busca))
      .sort((a, b) => {
        const va = valor(a);
        const vb = valor(b);
        const c = typeof va === 'string' ? porNome(va, vb) : va - vb;
        return c * ordem.direcao || b.total - a.total || porNome(a.empresa, b.empresa);
      });
    V.desenhaTabelaGrades($('#tabela-grades'), { grades: t.grades, empresas, totais: t.totais }, {
      sel,
      ordem,
      corDe,
      aoOrdenar: (campo) => {
        ordem.direcao = ordem.campo === campo ? -ordem.direcao : (campo === 'empresa' ? 1 : -1);
        ordem.campo = campo;
        desenhaAbaGrades();
      },
      aoEscolher: (escolha) => {
        estado.tabela.sel = { empresa: escolha.empresa || '', grade: escolha.grade || '' };
        desenhaAbaGrades();
        rolaPara('#selecao-grades');
      },
      aoAbrirEmpresa: irParaEmpresa,
    });
    $('#tabela-grades-resumo').textContent = `${plural(empresas.length, 'empresa', 'empresas')} e ${plural(t.pessoas.length, 'pessoa', 'pessoas')} com esses filtros.`;

    const caixa = $('#pessoas-grade');
    const titulo = $('#selecao-titulo');
    if (!sel.grade && !sel.empresa) {
      titulo.textContent = 'Clique num número da tabela para ver quem são as pessoas.';
      caixa.replaceChildren();
      return;
    }
    const pessoas = t.pessoas
      .filter((p) => (!sel.grade || p.grade === sel.grade) && (!sel.empresa || p.empresa === sel.empresa))
      .sort((a, b) => R.posicaoGrade(a.grade) - R.posicaoGrade(b.grade) || b.eventos - a.eventos || porNome(a.nome, b.nome));
    const quantas = plural(pessoas.length, 'pessoa', 'pessoas');
    if (sel.grade && sel.empresa) titulo.textContent = `${sel.grade} em ${sel.empresa}: ${quantas}`;
    else if (sel.grade) titulo.textContent = `${sel.grade} em todas as empresas: ${quantas}`;
    else titulo.textContent = `Todas as pessoas de ${sel.empresa}: ${quantas}`;
    V.desenhaListaPessoas(caixa, pessoas, { aoEscolher: irParaPessoa });
  }

  async function baixarGrades() {
    if (!window.XLSX) await esperaXLSX();
    if (!window.XLSX) { avisa('A peça que gera Excel não carregou. Verifique a internet e tente de novo.', 'erro'); return; }
    const t = estado.calc.tabelaGrades;
    const cab = ['Empresa', 'MU', ...t.grades, 'Total'];
    const linhas = [...t.empresas].sort((a, b) => b.total - a.total || porNome(a.empresa, b.empresa))
      .map((e) => [e.empresa, e.mu || '', ...t.grades.map((g) => e.porGrade[g] || 0), e.total]);
    linhas.push(['Total', '', ...t.grades.map((g) => t.totais[g] || 0), t.pessoas.length]);
    const pessoas = [...t.pessoas].sort((a, b) => porNome(a.empresa, b.empresa) || R.posicaoGrade(a.grade) - R.posicaoGrade(b.grade) || porNome(a.nome, b.nome))
      .map((p) => [p.nome, p.cargo || '', p.empresa, p.mu || '', p.grade, p.eventos, p.vezes, R.semDia(p.ultimo_contato) ? R.anoDe(p.ultimo_contato) : fmtData(p.ultimo_contato)]);
    const wb = window.XLSX.utils.book_new();
    const ws1 = window.XLSX.utils.aoa_to_sheet([cab, ...linhas]);
    ws1['!cols'] = cab.map((c, i) => ({ wch: i === 0 ? 30 : 12 }));
    const ws2 = window.XLSX.utils.aoa_to_sheet([['Pessoa', 'Cargo', 'Empresa', 'MU', 'Grade', 'Eventos', 'Interações', 'Última interação'], ...pessoas]);
    ws2['!cols'] = [28, 30, 28, 8, 16, 9, 11, 16].map((wch) => ({ wch }));
    window.XLSX.utils.book_append_sheet(wb, ws1, 'Grades por empresa');
    window.XLSX.utils.book_append_sheet(wb, ws2, 'Pessoas');
    window.XLSX.writeFile(wb, `grades-por-empresa-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  function desenhaFiltros() {
    const c = estado.calc;
    // Na aba de scan, sem nenhum scan ainda, os filtros não têm o que filtrar.
    const nadaParaFiltrar = estado.aba === 'scan' && !c.temScan;
    $('#linha-ano').hidden = c.anos.length < 2 || nadaParaFiltrar;
    V.desenhaChips($('#chips-ano'), [{ valor: 'Todos', rotulo: 'Todos os anos' },
      ...c.anos.map((a) => ({ valor: a, rotulo: a, n: (c.opAno.get(a) || new Set()).size }))], estado.ano,
    (ano) => { estado.ano = ano; estado.evento = ''; refaz(); });

    $('#linha-mu').hidden = !c.temMU || nadaParaFiltrar;
    const mus = [...c.opMu.keys()].sort((a, b) => (a === R.SEM_MU) - (b === R.SEM_MU) || porNome(a, b));
    V.desenhaChips($('#chips-mu'), [{ valor: 'Todas', rotulo: 'Todas as MUs' },
      ...mus.map((m) => ({ valor: m, rotulo: m, n: c.opMu.get(m).size, cor: m === R.SEM_MU ? null : corDe(m) }))], estado.mu,
    (mu) => { estado.mu = mu; estado.evento = ''; refaz(); });

    $('#linha-setor').hidden = c.temMU || nadaParaFiltrar || !estado.linhas.length;
    const setores = [...c.opSetor.keys()].sort((a, b) => (a === R.SEM_SETOR) - (b === R.SEM_SETOR) || porNome(a, b));
    V.desenhaChips($('#chips-setor'), [{ valor: 'Todos', rotulo: 'Todos os setores' },
      ...setores.map((x) => ({ valor: x, rotulo: x, n: c.opSetor.get(x).size, cor: x === R.SEM_SETOR ? null : corDe(x) }))], estado.setor,
    (setor) => { estado.setor = setor; estado.evento = ''; refaz(); });

  }

  function desenhaNumeros() {
    const r = estado.calc.resumo;
    $('#num-empresas').textContent = fmtN(r.empresas);
    $('#num-empresas-texto').textContent = r.recorrentes ? `empresas, ${fmtN(r.recorrentes)} em mais de um evento` : 'empresas encontraram a gente';
    $('#num-pessoas').textContent = fmtN(r.pessoas);
    $('#num-interacoes').textContent = fmtN(estado.calc.visiveis.length);
    $('#num-eventos').textContent = fmtN(r.eventos);
  }

  function desenhaEventos() {
    V.desenhaLinhaDoTempo($('#linha-eventos'), estado.calc.porEvento, estado.evento, (evento) => {
      estado.evento = evento;
      estado.empresa = '';
      estado.pessoa = '';
      estado.limiteMapa = LIMITE_MAPA;
      desenhaEventos();
      desenhaLista();
      if (evento) rolaPara('#empresas');
    });
    const caixa = $('#linha-eventos');
    const ativo = caixa.querySelector('.cz-evento.is-ativo');
    if (ativo) caixa.scrollLeft = Math.max(0, ativo.parentElement.offsetLeft - caixa.clientWidth / 2 + ativo.offsetWidth / 2);
  }

  function desenhaGrades() {
    V.desenhaGrades($('#grades'), estado.calc.grades, '', (grade) => {
      estado.tabela.sel = { empresa: '', grade };
      trocaAba('grades');
      rolaPara('#selecao-grades');
    });
  }

  const foiAoEvento = (lista) => !estado.evento || (lista || []).some((x) => x.evento === estado.evento);

  function empresasVisiveis() {
    const busca = R.chave(estado.busca);
    return estado.calc.empresas
      .filter((e) => foiAoEvento(estado.calc.eventosPorEmpresa.get(e.empresa)))
      .filter((e) => !busca || R.chave(`${e.empresa} ${e.mu} ${e.setor} ${estado.calc.nomesPorEmpresa.get(e.empresa) || ''}`).includes(busca))
      .sort((a, b) => b.eventos - a.eventos || b.interacoes - a.interacoes || b.pessoas - a.pessoas || porNome(a.empresa, b.empresa));
  }

  function pessoasVisiveis() {
    const busca = R.chave(estado.busca);
    return estado.calc.pessoas
      .filter((p) => foiAoEvento(estado.calc.eventosPorPessoa.get(p.chave)))
      .filter((p) => !busca || R.chave(`${p.nome} ${p.empresa} ${p.cargo} ${p.grade} ${p.mu}`).includes(busca))
      .sort((a, b) => b.eventos - a.eventos || b.vezes - a.vezes || porNome(a.nome, b.nome));
  }

  const abrePessoa = (chave) => { estado.pessoa = chave; estado.empresa = ''; estado.visao = 'pessoas'; desenhaLista(); rolaPara('#empresas'); };
  const abreEmpresa = (empresa) => { estado.empresa = empresa; estado.pessoa = ''; estado.visao = 'empresas'; desenhaLista(); rolaPara('#empresas'); };

  function desenhaLista() {
    const mostrando = estado.pessoa ? 'pessoa' : (estado.empresa ? 'empresa' : estado.visao);
    $('#area-filtros').hidden = mostrando === 'pessoa' || mostrando === 'empresa';
    $('#grade-empresas').hidden = mostrando !== 'empresas';
    $('#grade-pessoas').hidden = mostrando !== 'pessoas';
    $('#detalhe-empresa').hidden = mostrando !== 'empresa';
    $('#detalhe-pessoa').hidden = mostrando !== 'pessoa';
    $('#mapa-mais').hidden = true;

    if (mostrando === 'pessoa') {
      const info = estado.calc.pessoasMapa.find((p) => p.chave === estado.pessoa);
      const linhas = estado.linhas.filter((l) => !R.ehScan(l) && R.limpa(l.nome) && R.chavePessoa(l) === estado.pessoa);
      V.desenhaDetalhePessoa($('#detalhe-pessoa'), info, linhas, {
        corDe,
        aoVoltar: () => { estado.pessoa = ''; estado.visao = 'pessoas'; desenhaLista(); rolaPara('#empresas'); },
        aoVerEmpresa: abreEmpresa,
      });
      return;
    }
    if (mostrando === 'empresa') {
      const info = estado.calc.empresasMapa.find((e) => e.empresa === estado.empresa);
      const linhas = estado.linhas.filter((l) => !R.ehScan(l) && l.empresa === estado.empresa);
      V.desenhaDetalhe($('#detalhe-empresa'), info, linhas, {
        corDe,
        aoVoltar: () => { estado.empresa = ''; estado.visao = 'empresas'; desenhaLista(); rolaPara('#empresas'); },
        aoEscolherPessoa: abrePessoa,
        chaveDaPessoa: R.chavePessoa,
      });
      return;
    }

    const r = estado.calc.resumo;
    V.desenhaAlternador($('#alternador'), estado.visao, { empresas: r.empresas, pessoas: r.pessoas }, (visao) => { estado.visao = visao; estado.limiteMapa = LIMITE_MAPA; desenhaLista(); });
    const filtros = estado.evento ? [{ texto: `Quem foi ao ${estado.evento}`, aoLimpar: () => { estado.evento = ''; estado.limiteMapa = LIMITE_MAPA; desenhaEventos(); desenhaLista(); } }] : [];
    const comum = {
      totalEventos: estado.calc.totalEventos,
      evento: estado.evento,
      corDe,
      filtros,
    };
    // Mostra os primeiros e um botão para ver mais (com scan de crachá a lista pode ficar bem grande).
    const mostraMais = (total) => {
      const falta = total - estado.limiteMapa;
      const botao = $('#mapa-mais');
      botao.hidden = falta <= 0;
      if (falta > 0) botao.textContent = `Mostrar mais (faltam ${fmtN(falta)})`;
    };
    if (estado.visao === 'pessoas') {
      let resumo = `${plural(r.pessoas, 'pessoa', 'pessoas')} no mapa.`;
      if (r.pessoas > 1) resumo += r.pessoas_recorrentes ? ` ${fmtN(r.pessoas_recorrentes)} ${r.pessoas_recorrentes === 1 ? 'delas esteve' : 'delas estiveram'} em mais de um evento.` : ' Cada uma esteve em um evento até agora.';
      const pessoas = pessoasVisiveis();
      V.desenhaPessoas($('#grade-pessoas'), pessoas.slice(0, estado.limiteMapa), { ...comum, resumo, eventosDe: (k) => estado.calc.eventosPorPessoa.get(k) || [], aoEscolher: abrePessoa });
      mostraMais(pessoas.length);
    } else {
      const empresas = empresasVisiveis();
      V.desenhaEmpresas($('#grade-empresas'), empresas.slice(0, estado.limiteMapa), { ...comum, eventosDe: (e) => estado.calc.eventosPorEmpresa.get(e) || [], aoEscolher: abreEmpresa });
      mostraMais(empresas.length);
    }
  }

  // "120 interações, 45 por scan de crachá" (ou só "78 leituras" numa lista só de scan).
  const textoLinhas = (linhas, scans = 0) => {
    if (scans && scans >= linhas) return plural(linhas, 'leitura', 'leituras');
    const base = plural(linhas, 'interação', 'interações');
    return scans ? `${base}, ${fmtN(scans)} por scan de crachá` : base;
  };
  const marcaDaLista = (linhas, scans = 0) => (scans ? V.marcaScan(scans >= linhas ? 'Scan de crachá' : 'Com scan de crachá') : null);

  /* ---------- Aba Scan de crachá ---------- */

  const LIMITE_SCAN = 100;
  let ultimoScan = { pessoas: [], empresas: [] };

  // Leituras de crachá que passam pelos filtros de cima e pelo que foi escolhido nesta aba (evento, lugar, grade).
  function leiturasDoScan(ignorar = '') {
    const s = estado.scan;
    return estado.calc.visiveis.filter((l) => R.ehScan(l)
      && (ignorar === 'evento' || ignorar === 'tudo' || !s.evento || l.evento === s.evento)
      && (ignorar === 'tipo' || ignorar === 'tudo' || !s.tipo || (l.interacao || R.SCAN_PADRAO) === s.tipo)
      && (ignorar === 'grade' || ignorar === 'tudo' || !s.grade || R.gradeDaLinha(l) === s.grade));
  }

  function desenhaAbaScan() {
    const c = estado.calc;
    const s = estado.scan;
    $('#scan-vazio').hidden = c.temScan;
    $('#scan-conteudo').hidden = !c.temScan;
    if (!c.temScan) return;
    const relacionamento = estado.linhas.filter((l) => !R.ehScan(l));
    const geral = R.porScan(leiturasDoScan('tudo'), relacionamento);
    if (s.evento && !geral.eventos.some((e) => e.evento === s.evento)) s.evento = '';
    const doTipo = R.porScan(leiturasDoScan('tipo'));
    if (s.tipo && !doTipo.tipos.some((t) => t.tipo === s.tipo)) s.tipo = '';
    const daGrade = R.porScan(leiturasDoScan('grade'));
    if (s.grade && !daGrade.grades.some((g) => g.grade === s.grade)) s.grade = '';

    V.desenhaCartoesNumero($('#scan-numeros'), [
      { icone: 'cracha', valor: geral.pessoas, texto: geral.leituras > geral.pessoas ? `pessoas escaneadas, em ${plural(geral.leituras, 'leitura', 'leituras')}` : 'pessoas escaneadas' },
      { icone: 'empresa', valor: geral.empresas, texto: geral.empresas === 1 ? 'empresa' : 'empresas' },
      { icone: 'grade', valor: geral.alta, texto: 'da diretoria para cima (C-Level, VP, diretor, supex)' },
      { icone: 'volta', valor: geral.empresasComRelacionamento,
        texto: `de ${plural(geral.empresas, 'empresa', 'empresas')} também ${geral.empresasComRelacionamento === 1 ? 'está' : 'estão'} no relacionamento (convite, almoço, reunião…)` },
    ]);
    V.desenhaEventosScan($('#scan-eventos'), geral.eventos, s.evento, (evento) => {
      s.evento = evento;
      s.limite = LIMITE_SCAN;
      desenhaAbaScan();
      if (evento) rolaPara('#scan-quem');
    });
    V.desenhaGrades($('#scan-tipos'), doTipo.tipos.map((t) => ({ grade: t.tipo, pessoas: t.pessoas })), s.tipo, (tipo) => { s.tipo = tipo; s.limite = LIMITE_SCAN; desenhaAbaScan(); });
    V.desenhaGrades($('#scan-grades'), daGrade.grades, s.grade, (grade) => { s.grade = grade; s.limite = LIMITE_SCAN; desenhaAbaScan(); });

    const lista = R.porScan(leiturasDoScan(), relacionamento);
    V.desenhaAlternador($('#scan-alternador'), s.visao, { empresas: lista.empresas, pessoas: lista.pessoas }, (visao) => { s.visao = visao; s.limite = LIMITE_SCAN; desenhaAbaScan(); });
    const filtros = [];
    if (s.evento) filtros.push({ texto: `No ${s.evento}`, aoLimpar: () => { s.evento = ''; desenhaAbaScan(); } });
    if (s.tipo) filtros.push({ texto: s.tipo, aoLimpar: () => { s.tipo = ''; desenhaAbaScan(); } });
    if (s.grade) filtros.push({ texto: `Grade: ${s.grade}`, aoLimpar: () => { s.grade = ''; desenhaAbaScan(); } });
    V.desenhaFiltrosAtivos($('#scan-filtros-ativos'), filtros);

    const busca = R.chave(s.busca);
    const nomesDaEmpresa = new Map();
    for (const p of lista.listaPessoas) nomesDaEmpresa.set(p.empresa, `${nomesDaEmpresa.get(p.empresa) || ''} ${p.nome} ${p.cargo}`);
    let pessoas = lista.listaPessoas;
    let empresas = lista.listaEmpresas;
    if (s.soRelacionamento) {
      pessoas = pessoas.filter((p) => p.relacionamento.length);
      empresas = empresas.filter((e) => e.relacionamento);
    }
    if (busca) {
      pessoas = pessoas.filter((p) => R.chave(`${p.nome} ${p.empresa} ${p.cargo} ${p.grade} ${p.mu}`).includes(busca));
      empresas = empresas.filter((e) => R.chave(`${e.empresa} ${e.mu} ${e.setor} ${nomesDaEmpresa.get(e.empresa) || ''}`).includes(busca));
    }
    pessoas = [...pessoas].sort((a, b) => R.posicaoGrade(a.grade) - R.posicaoGrade(b.grade) || (b.relacionamento.length > 0) - (a.relacionamento.length > 0)
      || porNome(a.empresa, b.empresa) || porNome(a.nome, b.nome));
    empresas = [...empresas].sort((a, b) => b.pessoas - a.pessoas || b.alta - a.alta || porNome(a.empresa, b.empresa));
    ultimoScan = { pessoas, empresas };

    const filtrando = Boolean(busca || s.soRelacionamento || filtros.length);
    const total = s.visao === 'empresas' ? empresas.length : pessoas.length;
    if (s.visao === 'empresas') {
      V.desenhaTabelaScanEmpresas($('#scan-tabela'), empresas.slice(0, s.limite), { aoEscolher: irParaEmpresa, corDe });
      const comRel = empresas.filter((e) => e.relacionamento).length;
      $('#scan-contagem').textContent = `${plural(total, 'empresa', 'empresas')}${filtrando ? ' com esses filtros' : ''}; ${fmtN(comRel)} também no relacionamento. Nome sublinhado: clique para ver o relacionamento no mapa.`;
    } else {
      const relEmpresas = new Map(lista.listaEmpresas.filter((e) => e.relacionamento).map((e) => [e.empresa, e.relacionamento.nome || e.empresa]));
      V.desenhaTabelaScanPessoas($('#scan-tabela'), pessoas.slice(0, s.limite), {
        aoEscolher: (p) => irParaPessoa(p.relacionamento[0].chave), aoVerEmpresa: irParaEmpresa, empresaNoMapa: (empresa) => relEmpresas.get(empresa) || '',
      });
      const comRel = pessoas.filter((p) => p.relacionamento.length).length;
      $('#scan-contagem').textContent = `${plural(total, 'pessoa', 'pessoas')}${filtrando ? ' com esses filtros' : ''}; ${fmtN(comRel)} também no relacionamento. Nome sublinhado: clique para ver o relacionamento no mapa.`;
    }
    const falta = total - s.limite;
    $('#scan-mais').hidden = falta <= 0;
    if (falta > 0) $('#scan-mais').textContent = `Mostrar mais (faltam ${fmtN(falta)})`;
  }

  async function baixarScan() {
    if (!window.XLSX) await esperaXLSX();
    if (!window.XLSX) { avisa('A peça que gera Excel não carregou. Verifique a internet e tente de novo.', 'erro'); return; }
    const { pessoas, empresas } = ultimoScan;
    const relTexto = (p) => p.relacionamento.map((r) => `${r.interacao} · ${r.evento} (${dataCurta(r.data)})`).join('; ');
    const abaPessoas = [['Pessoa', 'Cargo', 'Grade', 'Empresa', 'MU', 'Setor', 'Onde foi escaneada', 'Leituras', 'Última leitura', 'Também no relacionamento', 'Relacionamento'],
      ...pessoas.map((p) => [p.nome, p.cargo || '', p.grade, p.empresa, p.mu || '', p.setor || '',
        p.eventos.map((e) => `${e.evento} (${V.fmtDias(e.dias)}): ${e.tipos.join(', ')}`).join('; '), p.leituras, dataCurta(p.ultima),
        p.relacionamento.length ? 'Sim' : 'Não', relTexto(p)])];
    const abaEmpresas = [['Empresa', 'MU', 'Setor', 'Pessoas escaneadas', 'Diretoria ou acima', 'Leituras', 'Eventos', 'Também no relacionamento', 'Interações de relacionamento', 'Anos de relacionamento'],
      ...empresas.map((e) => [e.empresa, e.mu || '', e.setor || '', e.pessoas, e.alta, e.leituras, e.eventos.join(', '), e.relacionamento ? 'Sim' : 'Não',
        e.relacionamento ? e.relacionamento.interacoes : 0, e.relacionamento ? e.relacionamento.anos.join(', ') : ''])];
    const wb = window.XLSX.utils.book_new();
    const ws1 = window.XLSX.utils.aoa_to_sheet(abaPessoas);
    ws1['!cols'] = [26, 30, 14, 26, 8, 12, 44, 9, 14, 12, 50].map((wch) => ({ wch }));
    const ws2 = window.XLSX.utils.aoa_to_sheet(abaEmpresas);
    ws2['!cols'] = [28, 8, 12, 12, 12, 9, 40, 12, 14, 16].map((wch) => ({ wch }));
    window.XLSX.utils.book_append_sheet(wb, ws1, 'Pessoas escaneadas');
    window.XLSX.utils.book_append_sheet(wb, ws2, 'Empresas');
    window.XLSX.writeFile(wb, `scan-de-cracha-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  const rolaPara = (seletor) => requestAnimationFrame(() => {
    const alvo = $(seletor);
    if (alvo && typeof alvo.scrollIntoView === 'function') alvo.scrollIntoView({ behavior: poucoMovimento() ? 'auto' : 'smooth', block: 'start' });
  });

  /* ---------- Gerenciar listas ---------- */

  function abreGerenciar() {
    desenhaGerenciar();
    abreJanela($('#dlg-gerenciar'));
  }

  function desenhaGerenciar() {
    if (!estado.calc) calcula();
    const listas = estado.calc.listas;
    const caixa = $('#lista-lotes');
    if (!listas.length) caixa.replaceChildren(el('li', {}, el('span', { class: 'nota', text: 'Nenhuma lista enviada ainda.' })));
    else {
      caixa.replaceChildren(...listas.map((ls) => el('li', { class: 'lista-bloco' },
        el('div', { class: 'lista-topo' },
          el('span', { class: 'lote-texto' },
            el('span', { class: 'lista-nome' }, el('b', { text: ls.lista }), marcaDaLista(ls.linhas, ls.scans)),
            el('span', { text: `${textoLinhas(ls.linhas, ls.scans)} de ${plural(ls.eventos.length, 'evento', 'eventos')}` })),
          el('button', { type: 'button', class: 'botao botao-perigo', text: 'Excluir a lista', 'data-lista': ls.lista, 'aria-label': `Excluir a lista ${ls.lista} inteira` })),
        el('ul', { class: 'envios' }, ...ls.envios.map((e) => {
          const nome = quemEnviou(e);
          const texto = [fmtQuando(e.criado_em), nome ? `por ${nome}` : '', e.arquivo].filter(Boolean).join(', ');
          // Envio que entrou com o tipo errado: dá para passar para scan de crachá (ou de volta para relacionamento) sem subir de novo.
          const temRel = e.linhas > (e.scans || 0);
          const temScan = (e.scans || 0) > 0;
          return el('li', {},
            el('span', { class: 'lote-texto' },
              el('span', {}, el('span', { text: `${texto}: ${textoLinhas(e.linhas, e.scans)}` }), ehMinha(e) ? el('span', { class: 'lote-voce', text: 'seu envio' }) : null)),
            el('span', { class: 'envio-botoes' },
              temRel ? el('button', { type: 'button', class: 'botao botao-secundario botao-pequeno', text: 'Marcar como scan de crachá', 'data-converter': R.ORIGEM_SCAN, 'data-envio': e.lote,
                'aria-label': `Marcar este envio de ${ls.lista} como scan de crachá` }) : null,
              temScan ? el('button', { type: 'button', class: 'botao botao-secundario botao-pequeno', text: 'Marcar como relacionamento', 'data-converter': R.ORIGEM_PADRAO, 'data-envio': e.lote,
                'aria-label': `Marcar este envio de ${ls.lista} como relacionamento` }) : null,
              el('button', { type: 'button', class: 'botao botao-perigo', text: 'Excluir envio', 'data-lote': e.lote, 'aria-label': `Excluir este envio de ${ls.lista}` })));
        })))));
    }
    const nomes = estado.calc.empresasTodas.map((e) => e.empresa).sort(porNome);
    const opcoes = nomes.map((n) => [n, n]);
    preencheSelect($('#juntar-origem'), [['', 'Escolha…'], ...opcoes], $('#juntar-origem').value);
    preencheSelect($('#juntar-destino'), [['', 'Escolha…'], ...opcoes], $('#juntar-destino').value);
    preencheSelect($('#setor-empresa'), [['', 'Escolha…'], ...opcoes], $('#setor-empresa').value);
    const setores = [...new Set([...R.SETORES, R.SEM_SETOR, ...estado.calc.empresasTodas.map((e) => e.setor)])];
    const atual = $('#setor-empresa').value ? setorDaEmpresa($('#setor-empresa').value) : '';
    preencheSelect($('#setor-novo'), [['', 'Escolha…'], ...setores.map((x) => [x, x])], $('#setor-novo').dataset.tocado ? $('#setor-novo').value : atual);
    $('#botao-baixar').disabled = !estado.linhas.length;
  }

  const ehMinha = (l) => Boolean(estado.usuario) && ((l.enviado_por_id && l.enviado_por_id === estado.usuario.id)
    || (!l.enviado_por_id && l.enviado_por && l.enviado_por === estado.usuario.email));

  function abrePerfil() {
    desenhaPerfil();
    abreJanela($('#dlg-perfil'));
  }

  function desenhaPerfil() {
    if (!estado.calc) calcula();
    $('#perfil-email').textContent = `Você entrou como ${estado.usuario.email}`;
    const campo = $('#perfil-campo-nome');
    if (document.activeElement !== campo) campo.value = estado.nome;
    const meus = estado.calc.lotes.filter(ehMinha);
    const interacoes = meus.reduce((t, l) => t + l.linhas, 0);
    const eventos = new Set(meus.flatMap((l) => l.eventos)).size;
    const resumo = $('#perfil-resumo');
    resumo.replaceChildren();
    if (!meus.length) resumo.append('Você ainda não subiu nenhuma lista. Quando subir, ela aparece aqui.');
    else resumo.append('Você fez ', el('b', { text: plural(meus.length, 'envio', 'envios') }), ', com ', el('b', { text: plural(interacoes, 'interação', 'interações') }), `, de ${plural(eventos, 'evento', 'eventos')}.`);
    $('#perfil-lotes').replaceChildren(...meus.map((l) => el('li', {},
      el('span', { class: 'lote-texto' },
        el('span', { class: 'lista-nome' }, el('b', { text: l.lista || l.arquivo || 'Lista sem nome' }), marcaDaLista(l.linhas, l.scans)),
        el('span', { text: `${l.arquivo ? `${l.arquivo}: ` : ''}${textoLinhas(l.linhas, l.scans)}` }),
        el('span', { text: fmtQuando(l.criado_em) })),
      el('button', { type: 'button', class: 'botao botao-perigo', text: 'Excluir', 'data-lote': l.lote, 'aria-label': `Excluir o envio ${l.arquivo || ''}` }))));
  }

  async function salvarNome() {
    const nome = R.limpa($('#perfil-campo-nome').value).slice(0, 80);
    if (!nome) { avisa('Escreva o seu nome.', 'erro'); return; }
    const botao = $('#botao-salvar-nome');
    botao.disabled = true;
    try {
      const { data, error } = await sb.auth.updateUser({ data: { nome } });
      if (error) throw error;
      if (data && data.user) estado.usuario = data.user;
      estado.nome = nome;
      $('#perfil-nome').textContent = nome;
      const resposta = await sb.from(TABELA).update({ enviado_por_nome: nome }).eq('enviado_por_id', estado.usuario.id);
      if (resposta.error) throw resposta.error;
      avisa('Nome salvo. As suas listas já aparecem com ele.');
      await recarregar();
      desenhaPerfil();
    } catch (e) {
      avisa(`Não deu para salvar o nome. ${traduzErro(e)}`, 'erro');
    } finally {
      botao.disabled = false;
    }
  }

  // Muda um envio inteiro de lado: relacionamento (mapa) ou scan de crachá (aba de scan).
  // Ao virar scan, o que não for um lugar conhecido vira "Visita ao estande" e as leituras repetidas
  // (mesma pessoa, no mesmo dia e lugar) viram uma só.
  async function converterEnvio(lote, para) {
    const paraScan = para === R.ORIGEM_SCAN;
    if (estado.semOrigem) {
      avisa('Para separar o scan de crachá falta 1 passo: no Supabase, abra o SQL Editor, cole o arquivo banco.sql novo e clique em Run.', 'erro');
      return;
    }
    const doEnvio = estado.linhas.filter((l) => l.lote === lote);
    const mudar = doEnvio.filter((l) => R.ehScan(l) !== paraScan);
    if (!mudar.length) return;
    const pergunta = paraScan
      ? `Marcar ${plural(mudar.length, 'linha', 'linhas')} deste envio como scan de crachá? Elas saem do mapa e vão para a aba Scan de crachá. Leituras repetidas (mesma pessoa, no mesmo dia e lugar) viram uma só.`
      : `Marcar ${plural(mudar.length, 'linha', 'linhas')} deste envio como relacionamento? Elas saem da aba Scan de crachá e voltam para o mapa.`;
    if (!window.confirm(pergunta)) return;
    const emPartes = async (ids, fazer) => {
      for (let i = 0; i < ids.length; i += 300) {
        const { error } = await fazer(ids.slice(i, i + 300));
        if (error) throw error;
      }
    };
    try {
      await emPartes(mudar.map((l) => l.id), (ids) => sb.from(TABELA).update({ origem: para }).in('id', ids));
      let juntadas = 0;
      if (paraScan) {
        const semLugar = mudar.filter((l) => !R.INTERACOES.includes(l.interacao));
        await emPartes(semLugar.map((l) => l.id), (ids) => sb.from(TABELA).update({ interacao: R.SCAN_PADRAO }).in('id', ids));
        const viradas = mudar.map((l) => ({ ...l, origem: R.ORIGEM_SCAN, interacao: R.INTERACOES.includes(l.interacao) ? l.interacao : R.SCAN_PADRAO }));
        const vistas = new Set(estado.linhas.filter((l) => R.ehScan(l) && R.limpa(l.nome)).map(R.chaveLeitura));
        const apagar = [];
        for (const l of viradas.sort((a, b) => a.id - b.id)) {
          if (!R.limpa(l.nome)) continue;
          const k = R.chaveLeitura(l);
          if (vistas.has(k)) apagar.push(l.id); else vistas.add(k);
        }
        await emPartes(apagar, (ids) => sb.from(TABELA).delete().in('id', ids));
        juntadas = apagar.length;
      }
      avisa(paraScan
        ? `Pronto: ${plural(mudar.length - juntadas, 'leitura foi', 'leituras foram')} para a aba Scan de crachá${juntadas ? ` (${plural(juntadas, 'leitura repetida foi juntada', 'leituras repetidas foram juntadas')})` : ''}. O mapa agora mostra só relacionamento.`
        : `Pronto: ${plural(mudar.length, 'linha voltou', 'linhas voltaram')} para o mapa, como relacionamento.`);
      await recarregar();
      desenhaGerenciar();
      desenhaPerfil();
    } catch (e) {
      avisa(`Não deu para mudar o envio. ${traduzErro(e)}`, 'erro');
      await recarregar();
      desenhaGerenciar();
    }
  }

  async function excluirLote(lote) {
    const info = estado.calc.lotes.find((l) => l.lote === lote);
    if (!info) return;
    if (!window.confirm(`Excluir este envio da lista “${info.lista}” (${plural(info.linhas, 'interação', 'interações')})? Ele some para todo mundo.`)) return;
    const { error } = await sb.from(TABELA).delete().eq('lote', lote);
    if (error) { avisa(`Não deu para excluir. ${traduzErro(error)}`, 'erro'); return; }
    avisa('Envio excluído.');
    await recarregar();
    desenhaGerenciar();
    desenhaPerfil();
  }

  async function apagaLotes(lotes) {
    for (let i = 0; i < lotes.length; i += 50) {
      const { error } = await sb.from(TABELA).delete().in('lote', lotes.slice(i, i + 50));
      if (error) throw error;
    }
  }

  async function excluirLista(nome) {
    const info = estado.calc.listas.find((l) => l.lista === nome);
    if (!info) return;
    if (!window.confirm(`Excluir a lista “${nome}” inteira (${plural(info.linhas, 'interação', 'interações')})? Ela some para todo mundo.`)) return;
    try {
      await apagaLotes(info.envios.map((e) => e.lote));
      avisa('Lista excluída.');
    } catch (e) {
      avisa(`Não deu para excluir. ${traduzErro(e)}`, 'erro');
    }
    await recarregar();
    desenhaGerenciar();
    desenhaPerfil();
  }

  async function juntarEmpresas() {
    const origem = $('#juntar-origem').value;
    const destino = $('#juntar-destino').value;
    if (!origem || !destino) { avisa('Escolha as duas empresas.', 'erro'); return; }
    if (origem === destino) { avisa('Escolha duas empresas diferentes.', 'erro'); return; }
    if (!window.confirm(`Juntar “${origem}” em “${destino}”? Todos os encontros de ${origem} passam para ${destino}.`)) return;
    const setorDestino = setorDaEmpresa(destino);
    const setorFinal = setorDestino !== R.SEM_SETOR ? setorDestino : setorDaEmpresa(origem);
    const chavesDestino = new Set(estado.linhas.filter((l) => l.empresa === destino).map(R.chaveLinha));
    const repetidas = estado.linhas.filter((l) => l.empresa === origem && chavesDestino.has(R.chaveLinha({ ...l, empresa: destino }))).map((l) => l.id);
    try {
      for (let i = 0; i < repetidas.length; i += 200) {
        const { error } = await sb.from(TABELA).delete().in('id', repetidas.slice(i, i + 200));
        if (error) throw error;
      }
      let resposta = await sb.from(TABELA).update({ empresa: destino, setor: setorFinal }).eq('empresa', origem);
      if (resposta.error) throw resposta.error;
      if (setorFinal !== setorDestino) {
        resposta = await sb.from(TABELA).update({ setor: setorFinal }).eq('empresa', destino);
        if (resposta.error) throw resposta.error;
      }
      resposta = await sb.from(TABELA_APELIDOS).upsert({ apelido: R.chaveEmpresa(origem), empresa: destino });
      if (resposta.error) throw resposta.error;
      resposta = await sb.from(TABELA_APELIDOS).update({ empresa: destino }).eq('empresa', origem);
      if (resposta.error) throw resposta.error;
      if (estado.empresa === origem) estado.empresa = destino;
      $('#juntar-origem').value = '';
      avisa(`Pronto: ${origem} agora faz parte de ${destino}.`);
      await recarregar();
      desenhaGerenciar();
    } catch (e) {
      avisa(`Não deu para juntar. ${traduzErro(e)}`, 'erro');
      recarregar();
    }
  }

  async function mudarSetor() {
    const empresa = $('#setor-empresa').value;
    const setor = $('#setor-novo').value;
    if (!empresa || !setor) { avisa('Escolha a empresa e o setor certo.', 'erro'); return; }
    const { error } = await sb.from(TABELA).update({ setor }).eq('empresa', empresa);
    if (error) { avisa(`Não deu para mudar o setor. ${traduzErro(error)}`, 'erro'); return; }
    delete $('#setor-novo').dataset.tocado;
    avisa(`Setor de ${empresa} agora é ${setor}.`);
    await recarregar();
    desenhaGerenciar();
  }

  // A biblioteca de Excel vem da internet e carrega em paralelo; espera um pouco por ela.
  const esperaXLSX = () => new Promise((pronto) => {
    const inicio = Date.now();
    const olha = () => { if (window.XLSX || Date.now() - inicio > 8000) pronto(); else setTimeout(olha, 250); };
    olha();
  });

  async function baixarDados() {
    if (!window.XLSX) await esperaXLSX();
    const cab = ['Evento', 'Data do evento', 'Empresa', 'MU', 'Setor', 'Nome', 'Cargo', 'Grade', 'Tipo de interação', 'Observações', 'Origem', 'Lista', 'Arquivo de origem', 'Enviado por'];
    const linhas = [...estado.linhas]
      .sort((a, b) => String(a.data_evento).localeCompare(String(b.data_evento)) || porNome(a.evento, b.evento) || porNome(a.empresa, b.empresa))
      .map((l) => [l.evento, R.semDia(l.data_evento) ? R.anoDe(l.data_evento) : fmtData(l.data_evento), l.empresa, l.mu || '', l.setor, l.nome || '', l.cargo || '', l.grade || '',
        l.interacao || '', l.observacoes || '', R.ROTULO_ORIGEM[origemDaLinha(l)], R.nomeDaLista(l), l.arquivo || '', quemEnviou(l)]);
    const hoje = new Date().toISOString().slice(0, 10);
    if (window.XLSX) {
      const ws = window.XLSX.utils.aoa_to_sheet([cab, ...linhas]);
      ws['!cols'] = [28, 14, 26, 10, 14, 24, 28, 14, 22, 32, 16, 28, 28, 24].map((wch) => ({ wch }));
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, ws, 'Lista');
      window.XLSX.writeFile(wb, `cruzamentos-${hoje}.xlsx`);
      return;
    }
    const seguro = (v) => { const s = String(v ?? ''); return /^[=+\-@]/.test(s) ? `'${s}` : s; };
    const csv = [cab, ...linhas].map((r) => r.map((c) => `"${seguro(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
    const a = el('a', { href: url, download: `cruzamentos-${hoje}.csv` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  /* ---------- Subir lista ---------- */

  const envio = { nomeArquivo: '', cabecalho: [], tabela: [], mapa: {}, previa: null, config: null, origemPedida: '', nomeAuto: true };
  const nomeBase = (arquivo) => R.limpa(String(arquivo || '').replace(/\.[a-z0-9]{2,5}$/i, ''));
  const marcado = (nome) => { const r = document.querySelector(`input[name="${nome}"]:checked`); return r ? r.value : ''; };
  const marca = (nome, valor) => $$(`input[name="${nome}"]`).forEach((r) => { r.checked = r.value === valor; });
  const ROTULO_CURTO = { evento: 'Evento', data: 'Data', empresa: 'Empresa', mu: 'MU', setor: 'Setor', nome: 'Nome', sobrenome: 'Sobrenome', cargo: 'Cargo',
    grade: 'Grade', email: 'E-mail', interacao: 'Tipo de interação', origem: 'Origem', observacoes: 'Observações' };

  // Parece uma lista de booth (scan de crachá)? Pelo nome do arquivo, pelos títulos das colunas
  // ou porque quase todas as linhas são "Visita ao estande".
  const pareceScan = (nomeArquivo, cabecalho, tabela = [], colunaTipo) => {
    const k = R.chave(nomeArquivo);
    if (/\b(scan|scans|scaneados?|escaneados?|cracha|crachas|badge|badges|leituras?|booth|booths|estande|estandes|stand|leads?)\b/.test(k) || /lead retrieval/.test(k)) return true;
    // Só títulos de coluna contam (textos longos, como a nota "Como usar" do modelo, ficam de fora).
    if ((cabecalho || []).filter((c) => R.limpa(c).length <= 40)
      .some((c) => /scan|leitura|capturad|leitor|badge|cracha|booth/.test(R.chave(c).replace(/ /g, '')))) return true;
    if (colunaTipo === undefined) return false;
    const tipos = tabela.map((l) => R.limpa(l[colunaTipo])).filter(Boolean);
    return tipos.length >= 3 && tipos.filter((t) => R.normalizaInteracao(t) === R.SCAN_PADRAO).length >= tipos.length * 0.8;
  };
  const listaEscolhida = () => (estado.calc ? estado.calc.listas.find((l) => l.lista === $('#lista-existente').value) : null) || null;
  const nomeDoEvento = (texto) => {
    const k = R.chave(texto);
    const conhecido = k ? eventosConhecidos().find(([nome]) => R.chave(nome) === k) : null;
    return conhecido ? conhecido[0] : R.limpa(texto);
  };
  // O evento desta lista: o único da coluna de evento ou, sem a coluna, o que foi escrito.
  function eventoDaPlanilha() {
    if (envio.mapa.evento !== undefined) {
      const nomes = [...new Set(envio.tabela.map((l) => R.chave(l[envio.mapa.evento])).filter(Boolean))];
      if (nomes.length > 1) return '';
      if (nomes.length === 1) return nomeDoEvento(envio.tabela.map((l) => R.limpa(l[envio.mapa.evento])).find(Boolean));
    }
    return nomeDoEvento($('#evento-padrao').value);
  }
  // Enquanto a pessoa não escreve um nome, a lista de scan se chama "Scan de crachá – evento".
  function sugereNomeLista() {
    if (!envio.nomeAuto || !envio.nomeArquivo) return;
    const evento = marcado('origem-envio') === R.ORIGEM_SCAN ? eventoDaPlanilha() : '';
    $('#nome-lista').value = evento ? `Scan de crachá – ${evento}` : nomeBase(envio.nomeArquivo);
  }

  // Lista nova ou atualização de uma lista que já subiu (somando o que é novo ou trocando a versão inteira).
  function configEnvio() {
    const tipo = marcado('tipo-envio') === 'atualizar' && $('#lista-existente').value ? 'atualizar' : 'nova';
    const lista = tipo === 'atualizar' ? $('#lista-existente').value : (R.limpa($('#nome-lista').value) || nomeBase(envio.nomeArquivo) || 'Lista sem nome');
    const modo = tipo === 'atualizar' && marcado('modo-atualizar') === 'trocar' ? 'trocar' : 'somar';
    // Ao atualizar uma lista só de scan ou só de relacionamento, vale o tipo dela; numa lista com as duas coisas, vale o que estiver marcado.
    const existente = tipo === 'atualizar' ? listaEscolhida() : null;
    let origem = marcado('origem-envio') === R.ORIGEM_SCAN ? R.ORIGEM_SCAN : R.ORIGEM_PADRAO;
    if (existente && (existente.scan || !existente.scans)) origem = existente.scan ? R.ORIGEM_SCAN : R.ORIGEM_PADRAO;
    return { tipo, lista, modo, origem, ondeScan: origem === R.ORIGEM_SCAN ? ($('#onde-scan').value || R.SCAN_PADRAO) : '' };
  }

  // O link "Baixe o modelo" leva ao modelo de scan ou ao de relacionamento, conforme o tipo de lista.
  // O modelo é um só para tudo (relacionamento e scan de crachá na mesma planilha, com a coluna Origem).
  function mostraModelo(scan) {
    $('#link-modelo-texto').textContent = scan ? 'Ainda não tem o arquivo?' : 'Ainda não tem a planilha?';
    $('#link-modelo-a').textContent = scan ? 'Baixe o modelo (o mesmo das outras listas)' : 'Baixe o modelo';
    $('#link-modelo-a').setAttribute('href', 'modelo-lista-cruzamentos.xlsx');
  }

  function mostraTipo() {
    const tipo = marcado('tipo-envio');
    $('#campo-nome-lista').hidden = tipo === 'atualizar';
    $('#campos-atualizar').hidden = tipo !== 'atualizar';
    const existente = tipo === 'atualizar' ? listaEscolhida() : null;
    // Lista só de um tipo: a atualização segue o tipo dela. Lista com as duas coisas: vale o que estiver marcado.
    const pura = Boolean(existente) && (existente.scan || !existente.scans);
    $$('input[name="origem-envio"]').forEach((r) => { r.disabled = pura; });
    if (pura) marca('origem-envio', existente.scan ? R.ORIGEM_SCAN : R.ORIGEM_PADRAO);
    const scan = marcado('origem-envio') === R.ORIGEM_SCAN;
    const tipoTexto = scan ? 'scan de crachá' : 'relacionamento';
    // Com a coluna Origem, cada linha diz o que é; o tipo marcado vale só para as linhas sem origem.
    const temColunaOrigem = envio.mapa.origem !== undefined;
    const notas = [];
    if (envio.autoScan && !existente) notas.push('Marcamos “Scan de crachá” porque o arquivo parece ser de booth (scan). Ele fica separado, na aba Scan de crachá. Se não for, troque acima.');
    if (existente) notas.push(existente.scan ? 'Esta lista é de scan de crachá.' : (existente.scans ? 'Esta lista tem relacionamento e scan de crachá.' : 'Esta lista é de relacionamento.'));
    if (temColunaOrigem) notas.push(`A planilha tem a coluna Origem: cada linha entra como ela diz (relacionamento ou scan de crachá). As linhas com a Origem em branco entram como ${tipoTexto}.`);
    else if (existente) notas.push(`A atualização entra como ${tipoTexto}.`);
    $('#nota-origem').textContent = notas.join(' ');
    $('#nota-origem').hidden = !notas.length;
    $('#campo-onde-scan').hidden = !scan && !temColunaOrigem;
    mostraModelo(scan);
  }

  function abreSubir(opcoes = {}) {
    if (!estado.calc) calcula();
    Object.assign(envio, { nomeArquivo: '', cabecalho: [], tabela: [], mapa: {}, previa: null, config: null, nomeAuto: true, autoScan: false,
      origemPedida: opcoes && opcoes.origem === R.ORIGEM_SCAN ? R.ORIGEM_SCAN : '' });
    marca('origem-envio', envio.origemPedida || R.ORIGEM_PADRAO);
    preencheSelect($('#onde-scan'), R.INTERACOES.filter((t) => t !== 'Convidado').map((t) => [t, t === R.SCAN_PADRAO ? 'No estande (visita ao estande)' : t]), R.SCAN_PADRAO);
    $('#nota-origem').hidden = true;
    $('#dlg-subir-titulo').textContent = envio.origemPedida ? 'Subir scan de crachá' : 'Subir lista de um evento';
    $('#zona-nota').textContent = envio.origemPedida ? 'Excel ou CSV: o modelo de scan ou o arquivo do jeito que veio do app de leitura de crachá do evento.' : 'Excel ou CSV. Pode ser o modelo ou a lista do jeito que veio do evento.';
    mostraModelo(Boolean(envio.origemPedida));
    $('#arquivo').value = '';
    $('#envio-resultado').hidden = true;
    $('#envio-falta-evento').hidden = true;
    $('#evento-padrao').value = '';
    $('#data-padrao').value = '';
    $('#nome-lista').value = '';
    const ano = new Date().getFullYear();
    preencheSelect($('#ano-padrao'), [ano - 2, ano - 1, ano, ano + 1].map((a) => [String(a), String(a)]), String(ano));
    const listas = estado.calc.listas;
    preencheSelect($('#lista-existente'), listas.length ? listas.map((l) => [l.lista, `${l.lista} (${plural(l.linhas, 'interação', 'interações')})`]) : [['', 'Ainda não há listas no mapa']], '');
    $$('input[name="tipo-envio"]').forEach((r) => { if (r.value === 'atualizar') r.disabled = !listas.length; });
    marca('tipo-envio', 'nova');
    marca('modo-atualizar', 'somar');
    mostraTipo();
    $('#envio-erro').hidden = true;
    $('.zona-titulo').textContent = envio.origemPedida ? 'Clique aqui e escolha o arquivo do scan' : 'Clique aqui e escolha a planilha do evento';
    const botao = $('#botao-enviar');
    botao.disabled = true;
    botao.textContent = 'Colocar no mapa';
    $('#lista-eventos').replaceChildren(...eventosConhecidos().map(([nome]) => el('option', { value: nome })));
    abreJanela($('#dlg-subir'));
  }

  function eventosConhecidos() {
    const mapa = new Map();
    for (const l of estado.linhas) {
      const k = R.chave(l.evento);
      if (!mapa.has(k)) mapa.set(k, [l.evento, String(l.data_evento || '').slice(0, 10)]);
    }
    for (const [nome, data] of EVENTOS_SUGERIDOS) if (!mapa.has(R.chave(nome))) mapa.set(R.chave(nome), [nome, data]);
    return [...mapa.values()].sort((a, b) => porNome(a[0], b[0]));
  }

  const decodifica = (bytes) => {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { return new TextDecoder('windows-1252').decode(bytes); }
  };

  async function lePlanilha(arquivo) {
    const erro = $('#envio-erro');
    erro.hidden = true;
    envio.nomeArquivo = arquivo.name || 'planilha';
    const ext = (envio.nomeArquivo.split('.').pop() || '').toLowerCase();
    let tabela;
    if (ext === 'csv' || ext === 'txt') {
      tabela = R.lerCSV(decodifica(new Uint8Array(await arquivo.arrayBuffer())));
    } else {
      if (!window.XLSX) await esperaXLSX();
      if (!window.XLSX) {
        erro.textContent = 'A peça que lê Excel não carregou (a rede pode estar bloqueando cdn.sheetjs.com). No Excel, salve a planilha como CSV (Arquivo > Salvar como > CSV) e suba o CSV.';
        erro.hidden = false;
        return;
      }
      const livro = window.XLSX.read(await arquivo.arrayBuffer(), { type: 'array', cellDates: true, dateNF: 'yyyy-mm-dd' });
      const comDados = livro.SheetNames.filter((n) => livro.Sheets[n] && livro.Sheets[n]['!ref']);
      // Os modelos têm a aba "Lista" (relacionamento) ou "Scan de crachá"; fora deles, vale a primeira aba com dados.
      const nomeAba = comDados.find((n) => ['lista', 'scan de cracha', 'scan', 'scans'].includes(R.chave(n))) || comDados[0] || livro.SheetNames[0];
      tabela = window.XLSX.utils.sheet_to_json(livro.Sheets[nomeAba], { header: 1, raw: false, dateNF: 'yyyy-mm-dd', defval: '', blankrows: false });
    }
    tabela = (tabela || []).map((linha) => (Array.isArray(linha) ? linha.map((c) => (c === null || c === undefined ? '' : String(c))) : []));
    if (!tabela.length) { erro.textContent = 'A planilha está vazia.'; erro.hidden = false; return; }
    const i = R.achaCabecalho(tabela);
    envio.cabecalho = (tabela[i] || []).map((c) => R.limpa(c));
    envio.tabela = tabela.slice(i + 1);
    envio.mapa = R.mapeiaColunas(envio.cabecalho);
    // Se já existe uma lista com o mesmo nome do arquivo, sugere que é uma atualização dela.
    const base = nomeBase(envio.nomeArquivo);
    $('#nome-lista').value = base;
    envio.nomeAuto = true;
    envio.autoScan = false;
    if (!envio.origemPedida) {
      // A coluna Origem não conta para achar que é scan: numa lista com as duas coisas, ela é só a coluna que separa.
      const cabecalhoSemOrigem = envio.cabecalho.filter((_, i) => i !== envio.mapa.origem);
      // Com a coluna Origem, cada linha já diz o que é: o tipo de interação não decide a lista toda.
      const colunaTipo = envio.mapa.origem === undefined ? envio.mapa.interacao : undefined;
      envio.autoScan = pareceScan(envio.nomeArquivo, cabecalhoSemOrigem, envio.tabela, colunaTipo);
      marca('origem-envio', envio.autoScan ? R.ORIGEM_SCAN : R.ORIGEM_PADRAO);
    }
    const mesma = estado.calc.listas.find((l) => R.chave(l.lista) === R.chave(base));
    if (mesma) { marca('tipo-envio', 'atualizar'); $('#lista-existente').value = mesma.lista; }
    mostraTipo();
    $('.zona-titulo').textContent = 'Trocar de planilha';
    $('#envio-arquivo').textContent = `Planilha escolhida: ${envio.nomeArquivo}`;
    $('#envio-resultado').hidden = false;
    desenhaMapaColunas();
    atualizaPrevia();
  }

  function desenhaMapaColunas() {
    const exemplos = envio.cabecalho.map((c, i) => {
      const achado = envio.tabela.slice(0, 30).map((l) => R.limpa(l[i])).find(Boolean) || '';
      return achado.length > 28 ? `${achado.slice(0, 27)}…` : achado;
    });
    const opcoes = [['', '(não tem na planilha)'], ...envio.cabecalho.map((c, i) => [String(i), `${c || `Coluna ${i + 1}`}${exemplos[i] ? ` (ex.: ${exemplos[i]})` : ''}`])];
    $('#mapa-colunas').replaceChildren(...R.CAMPOS.map((campo) => {
      const sel = el('select', { 'data-campo': campo.id });
      opcoes.forEach(([v, t]) => sel.append(new Option(t, v)));
      sel.value = envio.mapa[campo.id] === undefined ? '' : String(envio.mapa[campo.id]);
      sel.addEventListener('change', () => {
        if (sel.value === '') delete envio.mapa[campo.id];
        else envio.mapa[campo.id] = Number(sel.value);
        if (campo.id === 'origem') mostraTipo();
        atualizaPrevia();
      });
      return el('label', { class: 'campo' }, campo.id === 'empresa' ? `${campo.rotulo} (obrigatório)` : campo.rotulo, sel);
    }));
  }

  function atualizaPrevia() {
    if (!envio.tabela.length) return;
    sugereNomeLista();
    const config = configEnvio();
    // Ao trocar uma lista inteira, a versão anterior dela não conta como "já está no mapa".
    const existentes = config.tipo === 'atualizar' && config.modo === 'trocar' ? estado.linhas.filter((l) => R.nomeDaLista(l) !== config.lista) : estado.linhas;
    envio.config = config;
    envio.previa = R.preparaLinhas(envio.tabela, envio.mapa, {
      existentes,
      apelidos: estado.apelidos,
      eventoPadrao: $('#evento-padrao').value,
      dataPadrao: $('#data-padrao').value,
      anoPadrao: $('#ano-padrao').value,
      eventosExtras: EVENTOS_SUGERIDOS.map(([evento, data]) => ({ evento, data })),
      lista: config.lista,
      origem: config.origem,
      interacaoPadrao: config.ondeScan,
    });
    desenhaResumoEnvio();
  }

  // Se as datas do arquivo ficam longe da data conhecida do evento, talvez o evento escolhido esteja errado.
  function datasForaDoEvento(eventos) {
    const avisos = [];
    const porEvento = new Map();
    for (const e of eventos) {
      if (!porEvento.has(e.evento)) porEvento.set(e.evento, []);
      porEvento.get(e.evento).push(e.data);
    }
    const dias = (a, b) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000;
    for (const [evento, datas] of porEvento) {
      const conhecido = eventosConhecidos().find(([nome]) => R.chave(nome) === R.chave(evento));
      const dataEvento = conhecido ? conhecido[1] : '';
      if (!dataEvento || R.semDia(dataEvento)) continue;
      const cheias = datas.filter((d) => !R.semDia(d));
      if (cheias.some((d) => dias(d, dataEvento) > 7)) {
        avisos.push(`Atenção: as datas da planilha para o ${evento} (${V.fmtPeriodo(cheias)}) estão longe da data que o mapa já tem para esse evento (${fmtData(dataEvento)}). Confira se o evento está certo.`);
      }
    }
    return avisos;
  }

  // "FEBRABAN Tech 2026 (24 a 26/08/2026)": cada evento uma vez, com os dias que vieram.
  const textoEventos = (eventos) => {
    const m = new Map();
    for (const e of eventos) {
      if (!m.has(e.evento)) m.set(e.evento, []);
      m.get(e.evento).push(e.data);
    }
    return [...m.entries()].map(([evento, datas]) => `${evento} (${V.fmtPeriodo(datas)})`).join(', ');
  };

  const contagemTexto = (valores, limite = 6) => {
    const m = new Map();
    for (const v of valores) if (v) m.set(v, (m.get(v) || 0) + 1);
    const ordem = [...m.entries()].sort((a, b) => b[1] - a[1] || porNome(a[0], b[0]));
    const texto = ordem.slice(0, limite).map(([v, n]) => `${v} ${fmtN(n)}`).join(', ');
    return ordem.length > limite ? `${texto} e mais ${ordem.length - limite}` : texto;
  };

  function desenhaResumoEnvio() {
    const p = envio.previa;
    const config = envio.config;
    const ig = p.ignoradas;
    const n = p.linhas.length;
    const semColunaEvento = envio.mapa.evento === undefined;
    const semColunaData = envio.mapa.data === undefined;
    $('#envio-falta-evento').hidden = !(semColunaEvento || semColunaData || ig.semEvento || ig.semData);
    $('#campo-evento-padrao').hidden = !(semColunaEvento || ig.semEvento);
    $('#envio-pergunta-texto').textContent = (semColunaEvento || ig.semEvento)
      ? 'De qual evento é esta lista? A planilha não diz.'
      : 'A planilha não tem a data de todos os eventos. Sem data, a interação entra no ano escolhido; se souber o dia, escolha a data.';

    const blocos = [];
    // O que vai entrar: só scan, só relacionamento ou as duas coisas na mesma lista (coluna Origem).
    const nScan = p.linhas.filter(R.ehScan).length;
    const nRel = n - nScan;
    const scan = n ? nRel === 0 : config.origem === R.ORIGEM_SCAN;
    const misto = nScan > 0 && nRel > 0;
    const [umItem, variosItens] = scan ? ['leitura', 'leituras'] : ['interação', 'interações'];
    if (n) {
      const pessoas = new Set(p.linhas.filter((l) => l.nome).map((l) => `${l.empresa}|${R.chave(l.nome)}`)).size;
      const empresas = new Set(p.linhas.map((l) => l.empresa)).size;
      if (misto) {
        blocos.push(el('p', { class: 'resumo-grande' }, V.icone('participou'),
          el('span', { text: `${plural(nRel, 'interação de relacionamento vai', 'interações de relacionamento vão')} para o mapa e ${plural(nScan, 'leitura de scan de crachá vai', 'leituras de scan de crachá vão')} para a aba Scan de crachá` })));
        blocos.push(el('p', { class: 'nota', text: `São ${plural(pessoas, 'pessoa', 'pessoas')} de ${plural(empresas, 'empresa', 'empresas')}. A coluna Origem diz o que é cada linha, e uma coisa não se mistura com a outra.` }));
      } else if (scan) {
        blocos.push(el('p', { class: 'resumo-grande' }, V.icone('cracha'),
          el('span', { text: `${plural(pessoas, 'pessoa escaneada', 'pessoas escaneadas')} de ${plural(empresas, 'empresa', 'empresas')} vão para a aba Scan de crachá` })));
        blocos.push(el('p', { class: 'nota', text: `${plural(n, 'leitura', 'leituras')}: cada pessoa conta uma vez por dia em cada lugar (estande, palestra…). O scan fica separado: não entra no mapa de relacionamento.` }));
      } else {
        blocos.push(el('p', { class: 'resumo-grande' }, V.icone('participou'),
          el('span', { text: `${plural(n, 'interação', 'interações')} de ${plural(pessoas, 'pessoa', 'pessoas')} e ${plural(empresas, 'empresa', 'empresas')} vão entrar no mapa, como relacionamento` })));
        blocos.push(el('p', { class: 'nota', text: 'Se esta for uma lista de booth (scan de crachá), marque “Scan de crachá” lá em cima, para ela ficar separada.' }));
      }
      const anteriores = estado.linhas.filter((l) => R.nomeDaLista(l) === config.lista).length;
      let textoLista = `Lista nova: ${config.lista}.`;
      if (config.tipo === 'atualizar') {
        textoLista = config.modo === 'trocar'
          ? `Lista ${config.lista}: a versão anterior (${plural(anteriores, umItem, variosItens)}) sai do mapa e entra esta.`
          : `Lista ${config.lista}: entram só as ${variosItens} que ainda não estavam no mapa.`;
      }
      blocos.push(el('p', { class: 'nota nota-forte', text: textoLista }));
      blocos.push(el('p', { class: 'nota', text: `${new Set(p.eventos.map((e) => e.evento)).size === 1 ? 'Evento' : 'Eventos'}: ${textoEventos(p.eventos)}.` }));
      for (const aviso of datasForaDoEvento(p.eventos)) blocos.push(el('p', { class: 'nota nota-alerta', text: aviso }));
      if (misto) {
        blocos.push(el('p', { class: 'nota', text: `Tipos de interação (relacionamento): ${contagemTexto(p.linhas.filter((l) => !R.ehScan(l)).map((l) => l.interacao))}.` }));
        blocos.push(el('p', { class: 'nota', text: `Onde foram escaneadas (scan de crachá): ${contagemTexto(p.linhas.filter(R.ehScan).map((l) => l.interacao))}.` }));
      } else {
        blocos.push(el('p', { class: 'nota', text: `${scan ? 'Onde foram escaneadas' : 'Tipos de interação'}: ${contagemTexto(p.linhas.map((l) => l.interacao))}.` }));
      }
      if (p.linhas.some((l) => l.mu)) blocos.push(el('p', { class: 'nota', text: `MU: ${contagemTexto(p.linhas.map((l) => l.mu))}.` }));
      blocos.push(el('p', { class: 'nota', text: `Grade: ${contagemTexto(p.linhas.map((l) => l.grade))}.` }));
      for (const x of p.primeirasDoAno) {
        blocos.push(el('p', { class: 'nota', text: `Para ${plural(x.empresas, 'empresa', 'empresas')}, esta é a primeira interação de ${x.ano} no mapa.` }));
      }
    } else {
      let motivo = 'Nada para colocar no mapa ainda.';
      if (envio.mapa.empresa === undefined && envio.mapa.email === undefined) motivo = 'Não achamos a coluna com o nome da empresa. Abra “Ajustar colunas” e escolha qual é.';
      else if (ig.semEvento || ig.semData) motivo = 'Falta dizer de qual evento é esta lista (logo acima).';
      else if (ig.jaExistiam) motivo = `Nada de novo: todas as ${variosItens} desta planilha já estão no mapa.`;
      else if (ig.exemplo && !ig.semEmpresa && !ig.capgemini && !ig.repetidas) motivo = `A planilha só tem ${ig.exemplo === 1 ? 'a linha de exemplo' : 'as linhas de exemplo'}. Preencha as suas linhas embaixo dos exemplos e suba de novo.`;
      blocos.push(el('p', { class: 'resumo-grande nada' }, V.icone(scan ? 'cracha' : 'participou'), el('span', { text: motivo })));
    }
    const lidas = R.CAMPOS.filter((c) => envio.mapa[c.id] !== undefined).map((c) => ROTULO_CURTO[c.id] || c.rotulo);
    blocos.push(el('p', { class: 'nota', text: `Colunas lidas da planilha: ${lidas.join(', ') || 'nenhuma'}.` }));
    const fora = [
      [ig.jaExistiam, `${umItem} já estava no mapa`, `${variosItens} já estavam no mapa`],
      ...(scan ? [[ig.repetidas + ig.leiturasRepetidas, 'leitura repetida (mesma pessoa, no mesmo dia e lugar)', 'leituras repetidas (mesma pessoa, no mesmo dia e lugar)']]
        : [[ig.repetidas, 'linha exatamente igual a outra', 'linhas exatamente iguais a outras'],
          [ig.leiturasRepetidas, 'leitura de scan repetida (mesma pessoa, no mesmo dia e lugar)', 'leituras de scan repetidas (mesma pessoa, no mesmo dia e lugar)']]),
      [ig.capgemini, 'pessoa da própria Capgemini', 'pessoas da própria Capgemini'],
      [ig.semEmpresa, 'linha sem empresa (vazia, “Não informado”, “Estudante”…)', 'linhas sem empresa (vazia, “Não informado”, “Estudante”…)'],
      [ig.exemplo, 'linha de exemplo do modelo', 'linhas de exemplo do modelo'],
    ].filter(([q]) => q > 0).map(([q, um, varios]) => plural(q, um, varios));
    if (fora.length) blocos.push(el('p', { class: 'nota', text: `Ficam de fora: ${fora.join('; ')}.` }));
    $('#envio-resumo').replaceChildren(...blocos);
    $('#envio-amostra').replaceChildren(...p.linhas.slice(0, 5).map((l) => el('li', {},
      el('b', { text: l.empresa }),
      el('span', { text: [l.nome, l.cargo, l.interacao, misto && R.ehScan(l) ? 'scan de crachá' : ''].filter(Boolean).join(', ') || 'Pessoa não informada' }))));
    const botao = $('#botao-enviar');
    botao.disabled = n === 0;
    botao.textContent = n ? `Colocar no mapa (${fmtN(n)})` : 'Colocar no mapa';
  }

  async function enviar() {
    atualizaPrevia();
    const p = envio.previa;
    const config = envio.config;
    if (!p || !p.linhas.length) return;
    const botao = $('#botao-enviar');
    const erro = $('#envio-erro');
    erro.hidden = true;
    // Linha de scan só pode ser gravada se o banco já tiver a coluna "origem" (senão viraria relacionamento sem ninguém perceber).
    const nScan = p.linhas.filter(R.ehScan).length;
    const scan = nScan === p.linhas.length;
    if (nScan && estado.semOrigem) {
      erro.textContent = 'Para subir scan de crachá falta 1 passo: no Supabase, abra o SQL Editor, cole o arquivo banco.sql novo e clique em Run. Depois aperte Ctrl + F5 aqui e suba de novo.';
      erro.hidden = false;
      return;
    }
    botao.disabled = true;
    botao.textContent = 'Enviando…';
    const lote = novoId();
    const anteriores = config.tipo === 'atualizar' && config.modo === 'trocar'
      ? ((estado.calc.listas.find((l) => l.lista === config.lista) || { envios: [] }).envios.map((e) => e.lote)) : [];
    const registros = p.linhas.map((l) => paraGravar({ ...l, lista: config.lista, lote, arquivo: envio.nomeArquivo, enviado_por: estado.usuario.email || '', enviado_por_nome: estado.nome }));
    let enviados = 0;
    try {
      for (let i = 0; i < registros.length; i += 500) {
        const parte = registros.slice(i, i + 500);
        const { error } = await sb.from(TABELA).insert(parte);
        if (error) throw error;
        enviados += parte.length;
      }
      for (const x of p.setoresParaAtualizar) {
        await sb.from(TABELA).update({ setor: x.setor }).eq('empresa', x.empresa).eq('setor', R.SEM_SETOR);
      }
      // Na troca, a versão anterior só sai depois que a nova entrou inteira.
      if (anteriores.length) await apagaLotes(anteriores);
      fechaJanela($('#dlg-subir'));
      if (scan) {
        // Depois de subir um scan, mostra a aba de scan já no evento que entrou.
        const pessoas = new Set(p.linhas.filter((l) => l.nome).map(R.chavePessoa)).size;
        const eventos = [...new Set(p.linhas.map((l) => l.evento))];
        Object.assign(estado.scan, { evento: eventos.length === 1 ? eventos[0] : '', tipo: '', grade: '', limite: LIMITE_SCAN });
        let textoScan = `Pronto: ${plural(pessoas, 'pessoa escaneada entrou', 'pessoas escaneadas entraram')} na aba Scan de crachá (${plural(enviados, 'leitura', 'leituras')}) e o envio ficou salvo no seu perfil.`;
        if (config.tipo === 'atualizar') {
          textoScan = config.modo === 'trocar'
            ? `Pronto: a lista ${config.lista} foi trocada pela versão nova (${plural(enviados, 'leitura', 'leituras')}).`
            : `Pronto: ${plural(enviados, 'leitura nova entrou', 'leituras novas entraram')} na lista ${config.lista}.`;
        }
        avisa(`${textoScan} Quem está com o site aberto já está vendo.`);
        await recarregar();
        trocaAba('scan');
        rolaPara('#conteudo-scan');
        return;
      }
      estado.evento = p.eventos.length === 1 ? p.eventos[0].evento : '';
      estado.empresa = '';
      estado.pessoa = '';
      // Lista com as duas coisas: diz quantas linhas de cada.
      const partes = nScan ? ` (${plural(enviados - nScan, 'interação de relacionamento', 'interações de relacionamento')} no mapa e ${plural(nScan, 'leitura', 'leituras')} na aba Scan de crachá)` : '';
      let texto = `Pronto: ${plural(enviados, 'interação entrou', 'interações entraram')}${partes || ' no mapa'} e o envio ficou salvo no seu perfil.`;
      if (config.tipo === 'atualizar') {
        texto = config.modo === 'trocar'
          ? `Pronto: a lista ${config.lista} foi trocada pela versão nova (${plural(enviados, 'interação', 'interações')})${partes ? `, com ${plural(nScan, 'leitura', 'leituras')} de scan de crachá` : ''}.`
          : `Pronto: ${plural(enviados, 'interação nova entrou', 'interações novas entraram')} na lista ${config.lista}${partes}.`;
      }
      avisa(`${texto} Quem está com o site aberto já está vendo.`);
      await recarregar();
      rolaPara('#empresas');
    } catch (e) {
      erro.textContent = enviados
        ? `Entraram ${fmtN(enviados)} interações e o resto falhou: ${traduzErro(e)} Para tentar de novo, exclua este envio em “Gerenciar listas” e suba outra vez.`
        : `Não deu para enviar. ${traduzErro(e)}`;
      erro.hidden = false;
      if (enviados) recarregar();
      desenhaResumoEnvio();
    }
  }

  /* ---------- Planilha: incluir e corrigir clientes direto no site ---------- */

  const LISTA_PLANILHA = 'Planilha do site';
  const POR_PAGINA = 200;
  // Ordem dos campos ao montar uma linha para as regras (a mesma do upload de planilha).
  const CAMPOS_LINHA = ['evento', 'data', 'empresa', 'mu', 'setor', 'nome', 'sobrenome', 'cargo', 'grade', 'email', 'interacao', 'observacoes'];
  const MAPA_LINHA = Object.fromEntries(CAMPOS_LINHA.map((c, i) => [c, i]));
  // Campos que a linha azul empresta para o que for colado sem essas colunas.
  const CAMPOS_DE_CONTEXTO = ['evento', 'data', 'empresa', 'mu', 'setor', 'interacao'];
  const campoDaRegra = (campo) => (campo === 'data_evento' ? 'data' : campo);

  let nova = null;
  let edicao = null;
  let planilhaPendente = false;
  let assinaturaListas = '';

  const contextoRegras = (extra = {}) => ({
    existentes: estado.linhas,
    apelidos: estado.apelidos,
    eventosExtras: EVENTOS_SUGERIDOS.map(([evento, data]) => ({ evento, data })),
    ...extra,
  });
  const hojeLocal = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  // Tudo o que uma pessoa inclui à mão num dia fica junto, como um envio só.
  const loteDoDia = () => R.uuidDe(`${estado.usuario.id}|${hojeLocal()}|planilha`);
  const dataCurta = (d) => (R.semDia(d) ? R.anoDe(d) : fmtData(d));
  const linhaDe = (id) => estado.linhas.find((l) => l.id === id);

  function textoCelula(l, campo) {
    if (campo === 'data_evento') return { texto: dataCurta(l.data_evento), titulo: R.semDia(l.data_evento) ? 'Só o ano' : '' };
    if (campo === 'grade') {
      const g = R.limpa(l.grade);
      if (g && g !== R.SEM_GRADE) return { texto: g };
      const doCargo = R.inferirGrade(l.cargo);
      return { texto: doCargo || R.SEM_GRADE, apagado: true, titulo: doCargo ? 'Descoberta pelo cargo' : '' };
    }
    if (campo === 'setor') return { texto: l.setor || R.SEM_SETOR, apagado: !l.setor || l.setor === R.SEM_SETOR };
    return { texto: l[campo] || '' };
  }

  function valorEdicao(l, campo) {
    if (campo === 'data_evento') return dataCurta(l.data_evento);
    if (campo === 'grade') { const g = R.limpa(l.grade); return g && g !== R.SEM_GRADE ? g : ''; }
    if (campo === 'setor') return l.setor && l.setor !== R.SEM_SETOR ? l.setor : '';
    return l[campo] || '';
  }

  function opcoesDe(tipo) {
    if (tipo === 'setor') return [['', 'Pelo nome'], ...R.SETORES.map((x) => [x, x])];
    if (tipo === 'grade') return [['', 'Pelo cargo'], ...R.ORDEM_GRADES.map((g) => [g, g])];
    return [];
  }

  const origemCelula = (l) => {
    const quem = quemEnviou(l);
    return [R.ehScan(l) ? V.marcaScan('Scan') : null, el('span', { class: 'pl-origem-lista', text: R.nomeDaLista(l) }), quem ? el('span', { class: 'pl-origem-quem', text: `por ${quem}` }) : null];
  };

  function preparaPlanilha() {
    nova = P.montaNovaLinha($('#planilha-nova'), opcoesDe);
    edicao = P.ligaEdicao($('#planilha-linhas'), {
      linhaDe,
      valorEdicao,
      textoDe: textoCelula,
      opcoesDe,
      aoSalvar: salvarCelula,
      aoExcluir: excluirLinha,
      aoFechar: () => { if (planilhaPendente) desenhaPlanilha(); },
    });
    nova.tr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); incluirDaLinhaAzul(); }
    });
    nova.botao.addEventListener('click', incluirDaLinhaAzul);
    nova.controles.empresa.addEventListener('input', completaEmpresa);
    nova.controles.empresa.addEventListener('change', completaEmpresa);
    nova.controles.evento.addEventListener('input', completaEvento);
    nova.controles.evento.addEventListener('change', completaEvento);
    $('#conteudo-planilha').addEventListener('paste', aoColar);
    $('#busca-planilha').addEventListener('input', (e) => { estado.planilha.busca = e.target.value; estado.planilha.limite = POR_PAGINA; desenhaPlanilha(); });
    $('#so-minhas').addEventListener('change', (e) => { estado.planilha.soMinhas = e.target.checked; estado.planilha.limite = POR_PAGINA; desenhaPlanilha(); });
    $('#planilha-origem').addEventListener('change', (e) => { estado.planilha.origem = e.target.value; estado.planilha.limite = POR_PAGINA; desenhaPlanilha(); });
    $('#planilha-mais').addEventListener('click', () => { estado.planilha.limite += POR_PAGINA; desenhaPlanilha(); });
    $('#botao-baixar-planilha').addEventListener('click', baixarDados);
  }

  function abrePlanilha() {
    trocaAba('planilha');
    rolaPara('#conteudo-planilha');
    if (nova) nova.foca(nova.controles.evento.value ? 'nome' : 'evento');
  }

  function preencheListas() {
    const empresas = estado.calc ? estado.calc.empresasTodas.map((e) => e.empresa).sort(porNome) : [];
    const assinatura = `${estado.linhas.length}|${empresas.length}|${estado.linhas.length ? estado.linhas[estado.linhas.length - 1].id : 0}`;
    if (assinatura === assinaturaListas) return;
    assinaturaListas = assinatura;
    const opcao = (v) => el('option', { value: v });
    $('#pl-eventos').replaceChildren(...eventosConhecidos().map(([nome]) => opcao(nome)));
    $('#pl-empresas').replaceChildren(...empresas.map(opcao));
    $('#pl-mus').replaceChildren(...[...new Set(estado.linhas.map((l) => R.limpa(l.mu)).filter(Boolean))].sort(porNome).map(opcao));
    $('#pl-interacoes').replaceChildren(...[...new Set([...R.INTERACOES, ...estado.linhas.map((l) => l.interacao).filter(Boolean)])].map(opcao));
  }

  function desenhaPlanilha() {
    if (!nova) return;
    preencheListas();
    if (edicao.editando()) { planilhaPendente = true; return; }
    planilhaPendente = false;
    const { busca, soMinhas, origem, ordem, limite } = estado.planilha;
    const procura = R.chave(busca);
    let linhas = estado.linhas;
    if (soMinhas) linhas = linhas.filter(ehMinha);
    if (origem !== 'todas') linhas = linhas.filter((l) => origemDaLinha(l) === origem);
    if (procura) {
      linhas = linhas.filter((l) => R.chave([l.evento, dataCurta(l.data_evento), l.empresa, l.mu, l.setor, l.nome, l.cargo, R.gradeDaLinha(l),
        l.interacao, l.observacoes, R.nomeDaLista(l), quemEnviou(l), R.ehScan(l) ? 'scan de cracha' : ''].join(' ')).includes(procura));
    }
    const chaveDe = (l) => {
      if (ordem.campo === 'criado_em') return `${l.criado_em || ''}|${String(l.id).padStart(14, '0')}`;
      if (ordem.campo === 'data_evento') return String(l.data_evento || '');
      if (ordem.campo === 'grade') return String(R.posicaoGrade(R.gradeDaLinha(l))).padStart(4, '0');
      return R.chave(l[ordem.campo] || '');
    };
    const ordenadas = linhas.map((l) => [chaveDe(l), l])
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0) * ordem.direcao || (b[1].id - a[1].id))
      .map(([, l]) => l);
    const pagina = ordenadas.slice(0, limite);
    P.desenhaCabecalho($('#planilha-cabecalho'), ordem, (campo) => {
      ordem.direcao = ordem.campo === campo ? -ordem.direcao : (campo === 'criado_em' ? -1 : 1);
      ordem.campo = campo;
      desenhaPlanilha();
    });
    P.desenhaLinhas($('#planilha-linhas'), pagina, {
      texto: textoCelula,
      origem: origemCelula,
      icone: V.icone,
      vazio: procura || soMinhas || origem !== 'todas' ? 'Nada encontrado.' : 'A planilha ainda está vazia. Digite o primeiro cliente na linha azul e aperte Enter.',
    });
    const total = ordenadas.length;
    let contagem = `${plural(total, 'linha', 'linhas')}${procura || soMinhas || origem !== 'todas' ? ' encontradas' : ' na planilha'}.`;
    if (total > pagina.length) contagem += ` Mostrando ${fmtN(pagina.length)}.`;
    $('#planilha-contagem').textContent = contagem;
    $('#planilha-mais').hidden = total <= pagina.length;
  }

  // Ao escolher uma empresa que já está no mapa, a linha azul completa a MU e o setor dela.
  function completaEmpresa() {
    if (!estado.calc) return;
    const k = R.chaveEmpresa(nova.controles.empresa.value);
    if (!k) return;
    const apelido = estado.apelidos.find((a) => a.apelido === k);
    const info = estado.calc.empresasTodas.find((e) => (apelido ? e.empresa === apelido.empresa : R.chaveEmpresa(e.empresa) === k));
    if (!info) return;
    const mu = nova.controles.mu;
    if (info.mu && (!mu.value || mu.dataset.auto)) nova.preenche('mu', info.mu, true);
    const setor = nova.controles.setor;
    if (info.setor && info.setor !== R.SEM_SETOR && (!setor.value || setor.dataset.auto)) nova.preenche('setor', info.setor, true);
  }

  // Ao escolher um evento conhecido, a linha azul completa a data.
  function completaEvento() {
    const k = R.chave(nova.controles.evento.value);
    const ev = k ? eventosConhecidos().find(([nome]) => R.chave(nome) === k) : null;
    const data = nova.controles.data_evento;
    if (ev && ev[1] && (!data.value || data.dataset.auto)) nova.preenche('data_evento', dataCurta(ev[1]), true);
  }

  // Por que uma linha não entrou (o que falta), e qual campo mostrar.
  function motivoDe(ig) {
    if (ig.vazias) return ['Preencha pelo menos o evento, a data e a empresa.', 'evento'];
    if (ig.semEmpresa) return ['Falta a empresa.', 'empresa'];
    if (ig.semEvento) return ['Falta o evento.', 'evento'];
    if (ig.semData) return ['Falta a data. Pode ser só o ano (ex.: 2026).', 'data_evento'];
    if (ig.capgemini) return ['Pessoas da própria Capgemini não entram no mapa.', 'empresa'];
    if (ig.jaExistiam || ig.repetidas) return ['Essa interação já está no mapa (mesmo evento, pessoa e tipo). Mude o tipo de interação ou escreva uma observação.', 'interacao'];
    return ['Não deu para incluir. Confira os campos da linha azul.', 'evento'];
  }

  async function incluirDaLinhaAzul() {
    if (!estado.usuario || nova.botao.disabled) return;
    const v = nova.valores();
    const linha = CAMPOS_LINHA.map((c) => (c === 'data' ? v.data_evento : (v[c] || '')));
    const p = R.preparaLinhas([linha], MAPA_LINHA, contextoRegras({ lista: LISTA_PLANILHA }));
    if (!p.linhas.length) {
      const [texto, campo] = motivoDe(p.ignoradas);
      avisa(texto, 'erro');
      nova.foca(campo);
      return;
    }
    const registro = paraGravar({ ...p.linhas[0], lista: LISTA_PLANILHA, lote: loteDoDia(), arquivo: null, enviado_por: estado.usuario.email || '', enviado_por_nome: estado.nome });
    nova.botao.disabled = true;
    try {
      const { error } = await sb.from(TABELA).insert(registro);
      if (error) throw error;
      for (const x of p.setoresParaAtualizar) await sb.from(TABELA).update({ setor: x.setor }).eq('empresa', x.empresa).eq('setor', R.SEM_SETOR);
    } catch (e) {
      avisa(`Não deu para incluir. ${traduzErro(e)}`, 'erro');
      nova.botao.disabled = false;
      return;
    }
    nova.botao.disabled = false;
    avisa(`Incluído no mapa: ${registro.nome || 'pessoa sem nome'} (${registro.empresa}), ${registro.evento}. Quem está com o site aberto já está vendo.`);
    // Evento, data, empresa, MU, setor e tipo ficam, para incluir a próxima pessoa mais rápido.
    nova.limpa(['nome', 'cargo', 'grade', 'observacoes']);
    nova.foca('nome');
    await recarregar();
  }

  async function salvarCelula(id, campo, valor) {
    const linha = linhaDe(id);
    if (!linha) return false;
    const r = R.ajustaCampo(linha, campo, valor, contextoRegras());
    if (r.erro) { avisa(r.erro, 'erro'); return false; }
    const igual = (a, b) => (a ?? null) === (b ?? null);
    const mudou = Object.keys(r.mudancas).some((k) => !igual(linha[k], r.mudancas[k]));
    const empresa = r.mudancas.empresa || linha.empresa;
    const outras = r.propagar ? estado.linhas.filter((l) => l.empresa === empresa && l.id !== id) : [];
    const propaga = outras.some((l) => Object.keys(r.propagar).some((k) => !igual(l[k], r.propagar[k])));
    if (!mudou && !propaga) return true;
    try {
      if (mudou) {
        const { error } = await sb.from(TABELA).update(r.mudancas).eq('id', id);
        if (error) throw error;
      }
      if (propaga) {
        const { error } = await sb.from(TABELA).update(r.propagar).eq('empresa', empresa);
        if (error) throw error;
      }
    } catch (e) {
      avisa(`Não deu para salvar. ${traduzErro(e)}`, 'erro');
      return false;
    }
    Object.assign(linha, r.mudancas);
    if (propaga) {
      outras.forEach((l) => Object.assign(l, r.propagar));
      avisa(`${campo === 'mu' ? 'MU' : 'Setor'} de ${empresa} atualizado em ${plural(outras.length + 1, 'linha', 'linhas')}.`);
    }
    calcula();
    desenhaTudo();
    agendaRecarga();
    return true;
  }

  async function excluirLinha(id) {
    const linha = linhaDe(id);
    if (!linha) return;
    if (!window.confirm(`Excluir a linha de ${linha.nome || 'pessoa sem nome'} (${linha.empresa}, ${linha.evento})? Ela some para todo mundo.`)) return;
    const { error } = await sb.from(TABELA).delete().eq('id', id);
    if (error) { avisa(`Não deu para excluir. ${traduzErro(error)}`, 'erro'); return; }
    estado.linhas = estado.linhas.filter((l) => l.id !== id);
    calcula();
    desenhaTudo();
    avisa('Linha excluída.');
    agendaRecarga();
  }

  // Colar do Excel: várias linhas de uma vez (com ou sem a linha de títulos).
  function aoColar(e) {
    const alvo = e.target;
    if (alvo && alvo.closest && alvo.closest('#busca-planilha')) return;
    const texto = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
    if (!texto || !/[\t\n]/.test(texto.replace(/(\r?\n)+$/, ''))) return; // um valor só: cola normal no campo
    e.preventDefault();
    const campo = alvo && alvo.dataset && alvo.dataset.campo ? alvo.dataset.campo : 'evento';
    colarLinhas(texto, campo);
  }

  async function colarLinhas(texto, campoInicial) {
    if (!estado.usuario) return;
    const tabela = R.lerTSV(texto);
    if (!tabela.length) return;
    const titulos = R.mapeiaColunas(tabela[0].map((c) => R.limpa(c)));
    const temTitulos = titulos.empresa !== undefined && Object.keys(titulos).length >= 2;
    let mapa = titulos;
    if (!temTitulos) {
      // Sem títulos: as colunas seguem a ordem da planilha, a partir de onde o cursor estava.
      mapa = {};
      const ordem = P.CAMPOS.map(campoDaRegra);
      const largura = Math.max(...tabela.map((l) => l.length));
      ordem.slice(Math.max(0, ordem.indexOf(campoDaRegra(campoInicial)))).slice(0, largura).forEach((c, i) => { mapa[c] = i; });
    }
    const corpo = temTitulos ? tabela.slice(1) : tabela;
    const padrao = nova.valores();
    const linhas = corpo.map((l) => CAMPOS_LINHA.map((c) => {
      if (mapa[c] !== undefined) return R.limpa(l[mapa[c]]);
      // O que não veio colado e está na linha azul (evento, data, empresa…) vale para todas as linhas.
      return CAMPOS_DE_CONTEXTO.includes(c) ? R.limpa(padrao[c === 'data' ? 'data_evento' : c]) : '';
    }));
    const p = R.preparaLinhas(linhas, MAPA_LINHA, contextoRegras({ lista: LISTA_PLANILHA }));
    const ig = p.ignoradas;
    if (!p.linhas.length) {
      const [motivo, campo] = motivoDe(ig);
      avisa(ig.semEvento || ig.semData ? `${motivo} Escreva na linha azul e cole de novo.` : motivo, 'erro');
      nova.foca(campo);
      return;
    }
    const empresas = new Set(p.linhas.map((l) => l.empresa)).size;
    const fora = [
      [ig.jaExistiam, 'já estava no mapa', 'já estavam no mapa'],
      [ig.repetidas, 'repetida', 'repetidas'],
      [ig.semEmpresa, 'sem empresa', 'sem empresa'],
      [ig.semEvento, 'sem evento', 'sem evento'],
      [ig.semData, 'sem data', 'sem data'],
      [ig.capgemini, 'da própria Capgemini', 'da própria Capgemini'],
    ].filter(([q]) => q > 0).map(([q, um, varios]) => plural(q, um, varios));
    let pergunta = `${plural(p.linhas.length, 'interação', 'interações')} de ${plural(empresas, 'empresa', 'empresas')} vão entrar no mapa.`;
    if (fora.length) pergunta += `\nFicam de fora: ${fora.join('; ')}.`;
    const ex = p.linhas[0];
    pergunta += `\n\nConfira a 1ª linha: ${[ex.nome || 'sem nome', ex.cargo, ex.empresa, ex.evento, dataCurta(ex.data_evento), ex.interacao].filter(Boolean).join(' | ')}`;
    if (!window.confirm(`${pergunta}\n\nColar na planilha?`)) return;
    const lote = novoId();
    const registros = p.linhas.map((l) => paraGravar({ ...l, lista: LISTA_PLANILHA, lote, arquivo: 'Colado do Excel', enviado_por: estado.usuario.email || '', enviado_por_nome: estado.nome }));
    let enviados = 0;
    try {
      for (let i = 0; i < registros.length; i += 500) {
        const parte = registros.slice(i, i + 500);
        const { error } = await sb.from(TABELA).insert(parte);
        if (error) throw error;
        enviados += parte.length;
      }
      for (const x of p.setoresParaAtualizar) await sb.from(TABELA).update({ setor: x.setor }).eq('empresa', x.empresa).eq('setor', R.SEM_SETOR);
      avisa(`Pronto: ${plural(enviados, 'interação colada', 'interações coladas')} na planilha. Quem está com o site aberto já está vendo.`);
    } catch (e) {
      avisa(enviados ? `Entraram ${fmtN(enviados)} e o resto falhou: ${traduzErro(e)}` : `Não deu para colar. ${traduzErro(e)}`, 'erro');
    }
    await recarregar();
  }

  /* ---------- Eventos da página ---------- */

  function ligaEventos() {
    $('#form-login').addEventListener('submit', fazLogin);
    $('#botao-sair').addEventListener('click', async () => {
      try { await sb.auth.signOut(); } finally { saiu(); }
    });
    $('#busca').addEventListener('input', (e) => { estado.busca = e.target.value; estado.limiteMapa = LIMITE_MAPA; desenhaLista(); });
    $('#mapa-mais').addEventListener('click', () => { estado.limiteMapa += LIMITE_MAPA; desenhaLista(); });

    $('#botao-subir').addEventListener('click', () => abreSubir());
    $$('[data-acao="subir"]').forEach((b) => b.addEventListener('click', () => abreSubir()));
    $('#botao-subir-scan').addEventListener('click', () => abreSubir({ origem: R.ORIGEM_SCAN }));
    $('#busca-scan').addEventListener('input', (e) => { estado.scan.busca = e.target.value; estado.scan.limite = LIMITE_SCAN; desenhaAbaScan(); });
    $('#scan-so-rel').addEventListener('change', (e) => { estado.scan.soRelacionamento = e.target.checked; estado.scan.limite = LIMITE_SCAN; desenhaAbaScan(); });
    $('#scan-mais').addEventListener('click', () => { estado.scan.limite += LIMITE_SCAN; desenhaAbaScan(); });
    $('#botao-baixar-scan').addEventListener('click', baixarScan);
    $$('#botao-incluir, [data-acao="incluir"]').forEach((b) => b.addEventListener('click', abrePlanilha));
    $('#botao-gerenciar').addEventListener('click', abreGerenciar);
    $('#botao-perfil').addEventListener('click', abrePerfil);
    $('#botao-salvar-nome').addEventListener('click', salvarNome);
    $('#perfil-lotes').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-lote]');
      if (b) excluirLote(b.dataset.lote);
    });

    $$('dialog [data-fechar]').forEach((b) => b.addEventListener('click', () => fechaJanela(b.closest('dialog'))));
    $('#arquivo').addEventListener('change', async (e) => {
      const arquivo = e.target.files && e.target.files[0];
      if (!arquivo) return;
      try { await lePlanilha(arquivo); } catch (err) {
        const erro = $('#envio-erro');
        erro.textContent = `Não deu para ler a planilha. Confira se o arquivo abre no Excel. (${err && err.message ? err.message : err})`;
        erro.hidden = false;
      }
    });
    $('#evento-padrao').addEventListener('input', () => {
      const escolhido = eventosConhecidos().find(([nome]) => R.chave(nome) === R.chave($('#evento-padrao').value));
      if (escolhido && escolhido[1] && !$('#data-padrao').value) $('#data-padrao').value = escolhido[1];
      atualizaPrevia();
    });
    $('#data-padrao').addEventListener('change', atualizaPrevia);
    $('#ano-padrao').addEventListener('change', atualizaPrevia);
    $$('input[name="tipo-envio"], input[name="modo-atualizar"]').forEach((r) => r.addEventListener('change', () => { mostraTipo(); atualizaPrevia(); }));
    $$('input[name="origem-envio"]').forEach((r) => r.addEventListener('change', () => { envio.autoScan = false; mostraTipo(); atualizaPrevia(); }));
    $('#onde-scan').addEventListener('change', atualizaPrevia);
    $('#lista-existente').addEventListener('change', () => { mostraTipo(); atualizaPrevia(); });
    $('#nome-lista').addEventListener('input', () => { envio.nomeAuto = false; atualizaPrevia(); });
    $('#botao-enviar').addEventListener('click', enviar);

    $('#lista-lotes').addEventListener('click', (e) => {
      const converter = e.target.closest('button[data-converter]');
      if (converter) { converterEnvio(converter.dataset.envio, converter.dataset.converter); return; }
      const lista = e.target.closest('button[data-lista]');
      if (lista) { excluirLista(lista.dataset.lista); return; }
      const b = e.target.closest('button[data-lote]');
      if (b) excluirLote(b.dataset.lote);
    });
    $('#botao-juntar').addEventListener('click', juntarEmpresas);
    $('#botao-setor').addEventListener('click', mudarSetor);
    $('#setor-empresa').addEventListener('change', (e) => {
      delete $('#setor-novo').dataset.tocado;
      $('#setor-novo').value = e.target.value ? setorDaEmpresa(e.target.value) : '';
    });
    $('#setor-novo').addEventListener('change', (e) => { e.target.dataset.tocado = '1'; });
    $('#botao-baixar').addEventListener('click', baixarDados);
    $$('.aba').forEach((b) => b.addEventListener('click', () => trocaAba(b.dataset.aba)));
    $('#busca-grades').addEventListener('input', (e) => { estado.tabela.busca = e.target.value; desenhaAbaGrades(); });
    $('#botao-baixar-grades').addEventListener('click', baixarGrades);
    $('#botao-limpar-selecao').addEventListener('click', () => { estado.tabela.sel = { empresa: '', grade: '' }; desenhaAbaGrades(); });
    window.addEventListener('hashchange', () => { const aba = abaDoHash(); if (aba !== estado.aba && estado.calc) trocaAba(aba); });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && estado.usuario) agendaRecarga();
    });
  }

  iniciar();
})();
