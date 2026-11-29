// Importa o gerenciador de conexoes com o PostgreSQL.
const { Pool } = require('pg');
// Define se o servidor deve usar criptografia TLS para acessar o banco.
const ssl = process.env.DB_SSL === 'false' ? false : { rejectUnauthorized: false };
// Cria um conjunto reutilizavel de conexoes, usando a URL secreta do .env.
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl, max: 8, connectionTimeoutMillis: 10000 });
// Disponibiliza o pool para as rotas REST.
module.exports = pool;
