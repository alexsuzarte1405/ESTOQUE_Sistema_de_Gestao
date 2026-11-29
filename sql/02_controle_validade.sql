-- MIGRACAO 02: executar no SQL Editor do Supabase, inclusive para bancos ja existentes.
-- Registra lotes separados para permitir datas de validade diferentes do mesmo produto.
CREATE TABLE IF NOT EXISTS lotes (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 produto_id UUID NOT NULL REFERENCES produtos(id) ON DELETE RESTRICT,
 codigo VARCHAR(80) NOT NULL,
 validade DATE,
 quantidade INTEGER NOT NULL DEFAULT 0 CHECK (quantidade >= 0),
 criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 UNIQUE(produto_id, codigo)
);
CREATE INDEX IF NOT EXISTS idx_lotes_validade ON lotes(validade);
CREATE INDEX IF NOT EXISTS idx_lotes_produto ON lotes(produto_id);
-- Estoque ja cadastrado passa a ser um lote SEM VALIDADE INFORMADA.
-- Nenhum vencimento e inventado; complemente a data na interface se a conhecer.
INSERT INTO lotes (produto_id, codigo, quantidade)
SELECT p.id, 'SALDO-INICIAL', p.quantidade FROM produtos p
WHERE p.quantidade > 0 AND NOT EXISTS (SELECT 1 FROM lotes l WHERE l.produto_id = p.id)
ON CONFLICT (produto_id, codigo) DO NOTHING;
-- Guarda o lote e a data nos registros de movimentacoes futuras.
ALTER TABLE movimentacoes ADD COLUMN IF NOT EXISTS detalhe_lotes JSONB NOT NULL DEFAULT '[]'::jsonb;
