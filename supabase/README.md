# Configuração do Supabase

Se o projeto já foi configurado, não execute novamente a migration inicial de criação. Execute somente a nova migration necessária para a funcionalidade que estiver ativando.

1. No painel do Supabase, abra SQL Editor.
2. Execute o arquivo `migrations/20261223194500_create_bolao.sql`.
3. Execute também `migrations/20261223203000_grant_authenticated_access.sql` para conceder privilégios de tabela; as políticas RLS continuam restringindo as linhas. Se já executou uma versão anterior desse arquivo, pode executar a versão atual novamente.
4. Execute `migrations/20261223211500_delete_participant_rpc.sql` para habilitar a exclusão segura de participantes.
5. Execute `migrations/20261223212500_reset_unpublished_result.sql` para habilitar o reset de conferências de teste não publicadas.
6. Execute `migrations/20261223213000_reset_published_result.sql` para permitir reset administrativo também de resultado publicado.
7. Execute `migrations/20261223213500_participant_directory.sql` para disponibilizar aos participantes ativos a lista de nomes e valores das cotas.
8. Execute `migrations/20261223220000_create_games_bulk_rpc.sql` para habilitar o cadastro em massa de jogos.
9. Execute `migrations/20261223220500_support_extended_games.sql` para aceitar jogos de 6 a 20 dezenas e combinações repetidas em jogos separados.
10. No Supabase Auth, configure o URL do site e os URLs de redirecionamento.
11. Crie o primeiro administrador na Authentication e depois atualize seu perfil:

```sql
update public.profiles
set role = 'admin', full_name = 'Administrador'
where id = 'UUID_DO_USUARIO';
```

Variáveis públicas já configuradas no arquivo `.env` local:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Nunca adicione `service_role`, senha do banco ou outra chave secreta ao frontend.

## Cadastro de participantes

O botão **Novo participante** cria a conta no Supabase Auth, o perfil e o registro de participante.
A criação usa a Edge Function `create-participant`; a chave `service_role` fica somente no ambiente seguro do Supabase.

Para publicar a função neste projeto:

```powershell
npx.cmd supabase login
npx.cmd supabase link --project-ref waxxjqhylvipyegmvres
npx.cmd supabase functions deploy create-participant
npx.cmd supabase functions deploy delete-participant
```

O administrador informa nome, e-mail, senha inicial, valor da cota e situação do pagamento.
O participante recebe a senha inicial por um canal seguro. O cadastro é limitado a administradores ativos.

Na lista de participantes, a exclusão permanente remove o login, o cadastro, os jogos, as dezenas e os pagamentos vinculados. A operação fica registrada no log administrativo.

## Cadastro em massa de jogos

Em **Jogos → Cadastrar jogo → Vários jogos**, selecione um participante e cole um jogo por linha, com 6 a 20 dezenas separadas por espaço, vírgula ou ponto e vírgula. Cada lote aceita até 100 jogos; o banco valida e grava o lote em uma única transação. Combinações iguais em linhas diferentes são permitidas, mas uma dezena não pode se repetir dentro do mesmo jogo.

## Teste de resultado

Ao salvar seis dezenas em Configurações, o sistema confere os jogos automaticamente. A tela Jogos destaca as dezenas coincidentes e mostra os acertos; participantes só veem a conferência depois da publicação.
O botão de reset remove o resultado e as marcações de acertos. Para um resultado publicado, ele pede confirmação porque o resultado também desaparecerá para os participantes.

Na área de participante, **Participantes** mostra os nomes ativos e os valores das cotas. E-mails e situações de pagamento não são compartilhados.

O sorteio está configurado para 1º de janeiro de 2027, às 11h (horário de Brasília).
Se você já executou a migration antes dessa atualização, atualize a configuração existente:

```sql
update public.settings
set value = jsonb_set(
      jsonb_set(value, '{date}', '"2027-01-01T11:00:00-03:00"'::jsonb),
      '{whatsapp_url}',
      '"https://chat.whatsapp.com/FR3t5syrSdc0LFA2HB7Kkq?s=cl&p=a&iam=2"'::jsonb
    ),
    updated_at = now()
where key = 'draw';
```

## Lançamento manual do resultado

No painel administrativo, abra **Configurações → Resultado do sorteio**.
Informe as seis dezenas e salve como pendente; depois use **Conferir jogos** e revise as quadras, quinas e senas antes de publicar.
Os participantes só verão o resultado depois da publicação. Um resultado validado ou publicado não pode ser substituído por esse formulário.

## Consulta oficial de resultados

A Edge Function `check-mega-result` usa o endpoint público oficial da Caixa Econômica Federal:

`https://servicebus2.caixa.gov.br/portaldeloterias/api/megasena/{concurso}`

Ela aceita uma chamada autenticada de administrador e registra o resultado como `pending`. A função não está agendada automaticamente neste projeto; enquanto não for implantado um agendamento, use o lançamento manual em **Configurações → Resultado do sorteio**.

Para agendamento, configure no Supabase um Cron/pg_cron que chame a função diariamente após o horário do sorteio.
Não execute consultas excessivamente frequentes. O agendamento recomendado é uma verificação a cada 30–60 minutos durante o período definido.
