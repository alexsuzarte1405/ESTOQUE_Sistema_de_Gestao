-- Rodar no SQL Editor do Supabase (uma vez só).
-- Os ids são UUID gerados pelo próprio banco.
CREATE TABLE IF NOT EXISTS categorias (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome VARCHAR(100) NOT NULL UNIQUE,
  descricao TEXT NOT NULL DEFAULT '',
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS produtos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome VARCHAR(160) NOT NULL,
  categoria_id UUID NOT NULL REFERENCES categorias(id) ON DELETE RESTRICT,
  preco NUMERIC(12,2) NOT NULL CHECK (preco >= 0),
  quantidade INTEGER NOT NULL DEFAULT 0 CHECK (quantidade >= 0),
  estoque_minimo INTEGER NOT NULL DEFAULT 0 CHECK (estoque_minimo >= 0),
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS movimentacoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  produto_id UUID NOT NULL REFERENCES produtos(id) ON DELETE RESTRICT,
  tipo VARCHAR(10) NOT NULL CHECK (tipo IN ('entrada','saida')),
  quantidade INTEGER NOT NULL CHECK (quantidade > 0),
  observacao VARCHAR(240) NOT NULL DEFAULT '',
  data TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_produtos_categoria ON produtos(categoria_id);
CREATE INDEX IF NOT EXISTS idx_movimentacoes_produto_data ON movimentacoes(produto_id, data DESC);


-- Lotes: o mesmo produto pode ter lotes com validades diferentes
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
-- Produto que já tinha estoque ganha um lote SALDO-INICIAL sem validade
INSERT INTO lotes (produto_id, codigo, quantidade)
SELECT p.id, 'SALDO-INICIAL', p.quantidade FROM produtos p
WHERE p.quantidade > 0 AND NOT EXISTS (SELECT 1 FROM lotes l WHERE l.produto_id = p.id)
ON CONFLICT (produto_id, codigo) DO NOTHING;
-- Guarda de quais lotes saiu cada movimentação
ALTER TABLE movimentacoes ADD COLUMN IF NOT EXISTS detalhe_lotes JSONB NOT NULL DEFAULT '[]'::jsonb;
