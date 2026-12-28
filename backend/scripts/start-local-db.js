const path = require('path');
const fs = require('fs');
const EmbeddedPostgres = require('embedded-postgres').default || require('embedded-postgres');

async function startLocalPostgres() {
  const dataDir = path.resolve(__dirname, '..', '.pgdata');
  const isInitialized = fs.existsSync(path.join(dataDir, 'PG_VERSION'));

  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'postgres',
    password: 'postgres',
    port: 5432,
    persistent: true,
  });

  if (!isInitialized) {
    console.log(`[local-pg] Initializing PostgreSQL cluster at ${dataDir}...`);
    await pg.initialise();
  }

  console.log('[local-pg] Starting PostgreSQL server on 127.0.0.1:5432...');
  await pg.start();

  try {
    await pg.createDatabase('emi_management');
    console.log('[local-pg] Created database "emi_management".');
  } catch (err) {
    const msg = String(err?.message || '');
    if (msg.toLowerCase().includes('already exists')) {
      console.log('[local-pg] Database "emi_management" already exists.');
    } else {
      throw err;
    }
  }

  console.log('[local-pg] PostgreSQL is ready at postgresql://postgres:postgres@127.0.0.1:5432/emi_management');

  const shutdown = async () => {
    console.log('[local-pg] Stopping PostgreSQL...');
    try {
      await pg.stop();
    } finally {
      process.exit(0);
    }
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  // Keep process alive
  setInterval(() => {}, 1 << 30);
}

startLocalPostgres().catch((err) => {
  console.error('[local-pg] Failed:', err);
  process.exit(1);
});
