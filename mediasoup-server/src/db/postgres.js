const { drizzle } = require('drizzle-orm/node-postgres');
const { Pool } = require('pg');
const schema = require('./schema');

function createPostgresDatabase(connectionString) {
  const pool = new Pool({
    connectionString,
  });

  const db = drizzle({
    client: pool,
    schema,
  });

  return {
    pool,
    db,
    schema,
    async close() {
      await pool.end();
    },
  };
}

module.exports = {
  createPostgresDatabase,
};
