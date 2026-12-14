# Ponto · Park Sul Imóveis

Este é o app de ponto eletrônico do DP da Park Sul. Ele tem duas partes:

- **App do colaborador** (`app/index.html`): fica como um ícone na tela inicial do celular ou do computador. Nele, a pessoa bate o ponto, vê o espelho do mês e o banco de horas, pede ajuste, envia atestado e vê os comprovantes. Cada um só enxerga o que é seu.
- **Painel do RH** (`app/rh.html`): mostra quem bateu hoje, as pendências para aprovar, o espelho de cada pessoa, os abonos com anexo, a equipe e as jornadas, o local do ponto e os feriados. Ele é aberto de dentro do sistema principal.

Onde fica cada coisa:

| Parte | Serviço | Para quê |
|---|---|---|
| Banco de dados e login | Supabase | Marcações, ajustes, abonos, jornadas e quem é RH |
| Telas | GitHub Pages (repositório `departamento-pessoal-parksul`) | O app e o painel |
| Atestados e comprovantes | Google Drive, pela conta do RH | Arquivos de cada colaborador, em pastas separadas |
| Ponte com o Drive e com a planilha | Apps Script (`apps-script/Comprovantes.gs`) | Envio e abertura de arquivos, e cópia do ponto para a planilha do sistema principal |

## Regras que o sistema aplica

- A hora da marcação vem do **servidor**. Mudar o relógio do celular não muda nada.
- São **4 marcações por dia**: entrada, saída para o almoço, volta do almoço e saída. Depois de uma marcação, é preciso esperar 1 minuto para a próxima.
- **Local:** a marcação vale como "na imobiliária" quando o aparelho está dentro do raio configurado **ou** conectado à internet da imobiliária. Fora disso, a marcação é aceita, mas vai para o RH aceitar ou desconsiderar.
- **Tolerância (CLT, art. 58, §1º):** variação de até 5 minutos por marcação, somando até 10 minutos no dia, não conta. Se passar disso, conta tudo e vira crédito ou débito.
- **Banco de horas:** conta a partir de **04/12/2026**, somado ao saldo inicial de cada pessoa.
- **Jornada:** até 15/12/2026, segunda a sexta, das 08:00 às 17:48. A partir de **16/12/2026**, segunda a quinta das **08:30 às 18:00** e sexta das **08:30 às 17:30**, sempre com **1 hora de almoço**. O RH pode criar uma jornada nova, para toda a equipe ou para uma pessoa, a partir de qualquer data. A jornada antiga continua valendo para os dias anteriores.
- **Fim de semana, feriado e folga:** a marcação fica registrada, mas só conta depois que o RH autoriza.
- **Ajustes:** ninguém apaga nem altera uma marcação. O colaborador pede o ajuste com o motivo e o RH aprova ou recusa. Quando o RH lança o ajuste, ele já entra aprovado. O horário original fica sempre guardado.
- **Abonos:** podem ser do dia inteiro ou de um horário (por exemplo, das 08:30 às 10:30 para uma consulta). Atestado e declaração exigem o arquivo anexado. O abono de horário cobre o débito até a quantidade de minutos abonados.
- **Comprovante:** toda marcação gera um número único (NSR), que a pessoa pode ver e imprimir.

## Instalação, passo a passo

### 1. Supabase (uns 10 minutos)

1. Em [supabase.com](https://supabase.com), crie o projeto **departamento-pessoal-parksul** com a região **South America (São Paulo)**. Guarde a senha do banco num lugar seguro.
2. Abra **SQL Editor → New query**, cole todo o conteúdo de `supabase/schema.sql` e clique em **Run**.
3. Em **Authentication → Sign In / Providers**, desligue **Allow new users to sign up**. Assim, só entra quem o RH convidar.
4. Em **Authentication → URL Configuration**, coloque em **Site URL** o endereço do app, por exemplo `https://parksulimoveis.github.io/departamento-pessoal-parksul/app/`.
5. Em **Project Settings → API**, copie o **Project URL** e a chave **anon / publishable**. A chave **service_role** é secreta: ela vai só para o Apps Script, no passo 3.
6. **Primeiro acesso do RH:** abra **Table Editor → colaboradores → Insert row** e cadastre você mesma, com o seu e-mail e com `rh` marcado. Depois, em **Authentication → Users → Invite user**, convide esse e-mail. O link do convite leva ao app, onde você cria a senha.

### 2. GitHub (o Claude faz)

Depois que o GitHub estiver conectado, o Claude cria o repositório `departamento-pessoal-parksul`, sobe a pasta `app/` e liga o GitHub Pages. O arquivo `app/config.js` recebe o Project URL, a chave pública e o link do Apps Script.

Sobre a chave pública: ela pode ficar no site. Quem decide o que cada pessoa vê são as regras do banco (RLS), e não a chave.

### 3. Google Drive e Apps Script (uns 10 minutos, na conta do RH)

1. No Drive da conta do RH, crie a pasta **DP Park Sul – Comprovantes**. Copie o id dela, que é o trecho do endereço depois de `/folders/`.
2. Em [script.google.com](https://script.google.com), crie o projeto **DP Park Sul – Ponto** e cole o conteúdo de `apps-script/Comprovantes.gs`.
3. Em **Configurações do projeto → Propriedades do script**, cadastre:
   - `SUPABASE_URL`: o Project URL
   - `SUPABASE_ANON_KEY`: a chave pública
   - `SUPABASE_SERVICE_KEY`: a chave **service_role**
   - `PASTA_ID`: o id da pasta
   - `PLANILHA_ID`: o id da planilha que o sistema principal lê. É opcional.
4. Rode a função **testar** e autorize. O registro deve mostrar o nome da pasta.
5. Clique em **Implantar → Nova implantação → App da Web**, com "Executar como: **Eu**" e "Quem pode acessar: **Qualquer pessoa**". Copie o link, que termina em `/exec`, e mande para o Claude, para ele colocar no `config.js`.
6. Se for usar a planilha, rode **instalarSincronizacao** uma vez. A cópia passa a rodar a cada 15 minutos, nas abas `Ponto_Marcacoes`, `Ponto_Ajustes` e `Ponto_Abonos`.

"Qualquer pessoa" não deixa o Drive aberto. O script confere o login de quem chama e só entrega o arquivo ao dono ou ao RH.

### 4. Cadastro da equipe (no painel do RH)

1. Abra `rh.html` e entre.
2. Em **Equipe e jornada → + Colaborador**, cadastre cada pessoa com o e-mail, a admissão e o saldo inicial do banco em 03/12/2026.
3. No Supabase, em **Authentication → Users → Invite user**, convide cada e-mail. Cada pessoa recebe o link, cria a senha e já pode bater o ponto.
4. Em **Local e feriados**, abra o painel dentro da imobiliária e clique em **Usar minha localização atual → Salvar**. Depois, bata um ponto pela internet da imobiliária e copie o IP que aparece ali para o campo de IPs.
5. Inclua os feriados municipais e estaduais da cidade.

### 5. Instalar o ícone em cada aparelho

- **Android (Chrome):** abra o link do app, toque em ⋮ → **Instalar app** ou **Adicionar à tela inicial**.
- **iPhone (Safari):** abra o link, toque em Compartilhar → **Adicionar à Tela de Início**.
- **Computador (Chrome ou Edge):** abra o link e clique no ícone de instalar na barra de endereço. O app vira um ícone na área de trabalho.
- Na primeira marcação, **permita a localização**.

## Aviso aos colaboradores (LGPD)

Entregue antes de começar e guarde o ciente de cada um:

> **Aviso sobre o registro de ponto**
>
> A Park Sul Imóveis usa o app "Ponto Park Sul" para registrar a sua jornada de trabalho, como pede a lei trabalhista (CLT, art. 74).
>
> **O que registramos em cada marcação:** data e hora, a localização do aparelho **somente no momento da marcação**, o endereço de internet (IP) e o tipo de aparelho. Não há rastreamento contínuo. O app não acompanha onde você está fora da marcação.
>
> **Para que usamos:** para controlar a jornada, o banco de horas e as faltas, e para conferir se a marcação foi feita no local de trabalho.
>
> **Atestados e declarações** enviados pelo app ficam numa pasta restrita do RH e só são usados para abonar as faltas ou as horas correspondentes.
>
> **Quem vê:** você vê os seus registros. O RH vê os registros de todos.
>
> **Por quanto tempo guardamos:** pelo prazo exigido pela legislação trabalhista (até 5 anos após o fim do contrato).
>
> **Seus direitos:** você pode pedir ao RH uma cópia dos seus dados ou a correção do que estiver errado.
>
> Ciente: ____________________ Data: ___/___/______

## Pontos legais para conferir com o contador

- A jornada de 8h30 de segunda a quinta passa das 8 horas diárias. A compensação dentro da semana (42h, abaixo das 44h) precisa de um **acordo de compensação de jornada por escrito** com cada colaborador (CLT, art. 59, §6º).
- O banco de horas individual precisa de **acordo escrito**, e a compensação deve acontecer em até 6 meses (CLT, art. 59, §5º).
- Como a empresa tem menos de 20 empregados, o controle de ponto não é obrigatório (CLT, art. 74, §2º). Se o registro for usado como prova da jornada, convém seguir a Portaria 671/2021: comprovante, arquivos AFD/AEJ e registro do programa no INPI.

## Arquivos

```
supabase/schema.sql        banco, regras de acesso, funções e jornadas
app/index.html, app.js     app do colaborador (instalável)
app/rh.html, rh.js         painel do RH
app/calc.js                regras de cálculo (tolerância, banco, abonos), usadas também pelo sistema principal
app/api.js, config.js      conexão com o Supabase e o Apps Script
app/vendor/                biblioteca do Supabase (supabase-js 2.49.4, licença MIT)
apps-script/Comprovantes.gs envio de arquivos ao Drive e cópia para a planilha
```

## Ferramentas do Claude Code neste repositório

Configuradas em `.claude/settings.json` e `.mcp.json`, valem para toda conversa do Claude Code aberta neste repositório.

| Ferramenta | Origem | Para que serve | Proteções |
|---|---|---|---|
| Superpowers | Loja oficial de plugins da Anthropic (`superpowers@claude-plugins-official`), código em github.com/obra/superpowers | Planejar, testar e revisar antes de entregar | Só instruções em texto; não envia dados para fora |
| Chrome DevTools MCP | Google, github.com/ChromeDevTools/chrome-devtools-mcp (Apache-2.0), versão fixa 1.16.0 | Abrir as telas do app num navegador e testar | Estatísticas de uso desligadas, consulta ao CrUX desligada, checagem de atualização desligada, navegador isolado (perfil temporário, sem senhas salvas) e sem janela |

Não instalados: MarkItDown (servidor MCP ainda em versão de teste, sem autenticação e com acesso a qualquer arquivo ou link), OmniRoute e Graphify.

Bloqueios: o Claude não lê `.env`, chaves, certificados, credenciais, planilhas `.csv`/`.xlsx` e backups (lista em `permissions.deny`).
