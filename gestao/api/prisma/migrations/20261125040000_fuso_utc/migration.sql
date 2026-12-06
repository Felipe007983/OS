-- Prisma grava datas em UTC (timestamp sem fuso). Consultas SQL com parâmetros de data
-- só comparam certo se a sessão também estiver em UTC; o Postgres local pode vir com o fuso do
-- sistema operacional (ex.: America/Sao_Paulo) e deslocar os períodos em 3 horas.
-- Fixa o padrão do banco em UTC (vale para conexões novas). Não altera dados.
DO $$ BEGIN
  EXECUTE format('ALTER DATABASE %I SET timezone TO ''UTC''', current_database());
END $$;
