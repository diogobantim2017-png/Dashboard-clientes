# Mapa de cruzamentos: clientes × eventos

Site onde o time sobe as listas de cada evento e vê, ao vivo, quais clientes encontraram a Capgemini.

Este pacote já está ligado ao seu projeto do Supabase (o config.js está preenchido).

**O site já está no ar? Para esta atualização (scan de crachá separado do mapa):**

1. **Supabase (só se ainda não fez):** se você ainda não rodou o banco.sql da versão do scan de crachá, entre no projeto, clique em **SQL Editor**, cole tudo do arquivo **banco.sql** e clique em **Run**. Tem que aparecer “Success”. Ele só acrescenta uma coluna nova e não apaga nada. Se já rodou, pule este passo.
2. **GitHub:** clique em **Add file** → **Upload files**, arraste todos os arquivos do zip e clique em **Commit changes**. Espere 1 ou 2 minutos e aperte **Ctrl + F5** no site.

Se o passo 1 estiver faltando, o site funciona normal e mostra um aviso amarelo lembrando dele.

Para colocar no ar pela primeira vez são quatro partes. Faça uma de cada vez, na ordem.

---

## Parte 1. Supabase (onde os dados ficam guardados)

1. Entre em **supabase.com** com a sua conta.
2. Clique em **New project**.
   - Nome: `mapa-cruzamentos`
   - Senha do banco: crie uma e guarde (o site não usa, mas o Supabase pede).
   - Região: **South America (São Paulo)**.
   - Clique em **Create new project** e espere uns 2 minutos.
   - Se o Supabase avisar que você chegou ao limite de projetos grátis, use um projeto que você já tem (por exemplo, o do painel de eventos). As tabelas deste site têm nomes próprios e não mexem em nada que já existe.
3. No menu da esquerda, clique em **SQL Editor**.
4. Abra o arquivo **banco.sql** (dá para abrir no Bloco de Notas), copie tudo, cole no SQL Editor e clique em **Run**. Tem que aparecer “Success”.
   - Se você já tinha rodado um banco.sql antes, rode este também. Ele só acrescenta o que falta e não apaga nada.
5. Crie o acesso de cada pessoa do time:
   - Menu **Authentication** → **Users** → **Add user** → **Create new user**.
   - Digite o e-mail e uma senha.
   - Marque **Auto Confirm User**.
   - Clique em **Create user**.
   - Repita para cada pessoa (comece por você).
6. Feche a porta para quem não foi convidado:
   - Em **Authentication**, abra **Sign In / Providers**.
   - Desligue **Allow new users to sign up** e salve.
7. A Project URL e a chave publishable já estão no config.js. Esta parte está feita.

## Parte 2. GitHub (onde os arquivos do site ficam)

1. Descompacte o arquivo zip: clique com o botão direito → **Extrair tudo**.
2. Entre em **github.com**, clique no **+** (canto de cima) → **New repository**.
3. Nome: `mapa-cruzamentos`. Marque **Private**. Clique em **Create repository**.
4. Na página que abrir, clique no link **uploading an existing file**.
5. Abra a pasta descompactada, selecione **todos os arquivos** de dentro dela e arraste para a página do GitHub.
6. Espere todos aparecerem na lista e clique em **Commit changes**.
7. O arquivo **config.js** já vem preenchido com o seu projeto do Supabase. Não precisa mexer nele.

## Parte 3. Render (o que coloca o site no ar)

1. Entre em **render.com**.
2. Clique em **New +** → **Static Site**.
3. Se pedir, conecte o GitHub e escolha o repositório **mapa-cruzamentos**.
4. Preencha:
   - **Build Command**: deixe em branco.
   - **Publish Directory**: digite só um ponto: `.`
5. Clique em **Deploy Static Site**.
6. Em 1 ou 2 minutos aparece o endereço do site, no topo da página (algo como `https://mapa-cruzamentos.onrender.com`).

## Parte 4. Usar com o time

1. Abra o endereço do site (o link do Render) e entre com o seu e-mail e a sua senha.
2. Clique em **Subir lista de um evento** e suba a primeira lista.
3. Mande o mesmo link para o time. Cada pessoa abre no próprio computador e entra com o acesso que você criou para ela (Parte 1, passo 5).
4. Tudo fica salvo no Supabase: quem entrar no link vê as mesmas listas, e o que uma pessoa sobe aparece na hora para as outras.
5. Pessoa nova no time? Crie o acesso dela no Supabase (Authentication → Users → Add user) e mande o link.

---

## Bom saber

- **Se o site mostrar “Falta ligar o site ao Supabase”:** o config.js no GitHub ainda não tem a Project URL e a chave publishable (Parte 2, passo 7). Sem isso, o site não pede senha e não salva nada.
- **Se o site disser que os arquivos estão misturados:** suba de novo todos os arquivos do zip no GitHub, incluindo o index.html, e aperte **Ctrl + F5** na página do site.
- **Meu perfil:** clicando no seu nome, no topo, você vê as listas que subiu e pode trocar o nome que aparece para o time. Cada lista fica gravada com o nome de quem subiu.
- **Aba “Planilha” (o jeito mais rápido):** clique em **Incluir cliente**. Digite o cliente na linha azul e aperte Enter: ele entra no mapa na hora, para todo mundo. Evento, data e empresa continuam preenchidos para a próxima pessoa. Para corrigir, clique na célula, mude e aperte Enter (Tab vai para a próxima, Esc desiste). Para trazer várias linhas, copie do Excel (de preferência junto com a linha de títulos) e cole com Ctrl+V. O link direto desta aba é o endereço do site com #planilha no final.
- **Subir uma lista:** botão **Subir lista de um evento**. O site aceita o modelo de planilha e também listas do jeito que vêm dos eventos (Excel ou CSV). Antes de enviar, ele mostra quantas interações vão entrar, quais colunas leu e o que fica de fora.
- **Cada interação conta:** se a pessoa foi ao almoço e ao coquetel do mesmo evento, são duas interações. Só fica de fora a linha exatamente igual a outra.
- **Compilado do ano:** suba o mesmo arquivo e escolha “Uma atualização de uma lista que já está no mapa”. “Somar só o que é novo” acrescenta o que faltava; “Trocar a lista inteira” substitui a versão anterior (use quando corrigiu nomes ou tirou linhas). Em **Gerenciar listas** dá para ver cada envio, quando e por quem.
- **MU e grade:** se a planilha tiver as colunas MU e Grade, o site filtra por MU e mostra quantas pessoas há em cada grade. Sem a coluna Grade, ele descobre pelo cargo (vale também para listas que já estavam no mapa).
- **Aba “Grades por empresa”:** uma tabela com todas as empresas nas linhas e as grades nas colunas. Clique num número para ver quem são as pessoas; clique no nome da empresa ou da pessoa para ver a história. O botão “Baixar esta tabela (Excel)” gera a planilha para acompanhar. Dá para mandar o link direto desta aba: é o endereço do site com #grades no final.
- **Aba “Scan de crachá”:** para os leads que vieram do scan de crachá (todo mundo que passou no estande ou numa ativação). Clique em **Subir scan de crachá**, escolha o arquivo do jeito que veio do app de leitura do evento e diga de qual evento é. Se os crachás foram anotados à mão, ou se vocês quiserem tudo numa planilha só, use o modelo de planilha (botão **Baixar modelo de planilha**, na mesma aba). A mesma pessoa lida mais de uma vez no mesmo dia e no mesmo lugar conta uma vez; em dias diferentes, ou no estande e numa palestra, conta separado. A aba mostra quantas pessoas foram escaneadas, por evento e por dia, onde, as grades e quem também está nas listas de relacionamento (convite, almoço, reunião). O link direto é o endereço do site com #scan no final.
- **Scan e relacionamento na mesma planilha:** a planilha (e o compilado do ano) pode ter as duas coisas juntas. Na coluna **Origem**, escolha “Scan de crachá” ou “Relacionamento”; em branco, entra como relacionamento. Para o scan, a data é o dia em que o crachá foi lido e o Tipo de interação é onde foi lido (em branco, conta como estande). Antes de enviar, o site mostra quantas linhas vão para o mapa (relacionamento) e quantas para a aba Scan de crachá.
- **Scan separado do relacionamento:** o mapa e a aba de grades mostram só relacionamento (convites, almoços, reuniões…). O scan de crachá (booth) fica só na aba **Scan de crachá**, e um não se mistura com o outro. Na aba de scan, a coluna **Relacionamento** mostra quem também está nas listas de relacionamento; o nome sublinhado leva ao relacionamento da pessoa no mapa.
- **Lista de booth:** o site reconhece sozinho um arquivo de booth (com “booth”, “estande”, “scan”, “crachá” ou “leads” no nome, ou com quase todas as linhas como visita ao estande) e marca “Scan de crachá”. Confira antes de enviar: o resumo diz para onde cada coisa vai.
- **Entrou errado?** Em **Gerenciar listas**, cada envio tem o botão **Marcar como scan de crachá** (ou **Marcar como relacionamento**). Ele muda o envio de lado sem precisar subir de novo; ao virar scan, leituras repetidas da mesma pessoa no mesmo dia viram uma só.
- **Planilha:** o seletor **Mostrar** deixa ver tudo, só relacionamento ou só scan de crachá.
- **Anos:** sem a data, a interação entra no ano escolhido. Quando houver mais de um ano, aparece o filtro de ano, e cada empresa ou pessoa mostra se também interagiu em outro ano.
- **Errou a lista?** Clique em **Gerenciar listas** e em **Excluir** na lista errada.
- **Mesma empresa com dois nomes?** Em **Gerenciar listas**, use **A mesma empresa apareceu com dois nomes?**. As próximas listas já entram com o nome certo.
- **Atualizar o site depois:** no GitHub, clique em **Add file** → **Upload files**, arraste todos os arquivos novos e clique em **Commit changes**. O config.js deste zip já vem com os dados do seu Supabase, então pode subir junto. O Render atualiza sozinho em 1 ou 2 minutos; depois aperte **Ctrl + F5** no site.
- **Logo da Capgemini no topo (opcional):** suba no GitHub o arquivo oficial do logo com o nome `logo-capgemini.svg` e ele aparece sozinho.
- **Projeto parado:** no plano grátis, o Supabase pausa o projeto depois de uns dias sem ninguém usar. Se o site parar de carregar, entre no Supabase e clique em **Restore project**.
- **Privacidade (LGPD):** o site guarda empresa, nome, cargo e tipo de interação. E-mails servem só para descobrir a empresa e não são guardados; telefone e outras colunas do arquivo de scan também não. Pessoas da própria Capgemini ficam de fora sozinhas. O arquivo original do scan continua sendo a fonte para o follow-up dos leads.

## Arquivos

| Arquivo | Para que serve |
| --- | --- |
| index.html | a página do site |
| estilo.css | cores e visual |
| app.js | o funcionamento do site |
| regras.js | como o site lê as planilhas e faz as contas |
| visual.js | os cartões, a linha do tempo e os ícones |
| planilha.js | a aba Planilha (incluir e corrigir clientes direto no site) |
| config.js | onde ficam a Project URL e a chave publishable |
| supabase.js | peça pronta que conecta o site ao Supabase (não mexa) |
| banco.sql | cria as tabelas no Supabase (Parte 1) |
| modelo-lista-cruzamentos.xlsx | modelo de planilha para o time preencher (relacionamento e scan de crachá, com a coluna Origem) |
