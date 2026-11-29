// Conexão com o banco PostgreSQL (Supabase) usando a URL do .env
const { Pool, types } = require('pg');

// Números com casas decimais (preço, total) chegam como número
// e as datas de validade chegam como texto AAAA-MM-DD
types.setTypeParser(1700, parseFloat);
types.setTypeParser(1082, (data) => data);

const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DB_SSL === 'false' ? false : { rejectUnauthorized: false }, // o Supabase exige SSL
  max: 8,
  connectionTimeoutMillis: 10000
});

// Usa o horário do Brasil para saber qual é o dia de hoje (validade dos lotes)
db.on('connect', (cliente) => {
  cliente.query("SET TIME ZONE 'America/Bahia'").catch(() => {});
});

// Se a conexão cair, mostra o erro sem derrubar o servidor
db.on('error', (erro) => console.error(erro.message));

module.exports = db;
