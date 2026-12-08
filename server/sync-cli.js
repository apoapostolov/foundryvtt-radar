import { closeDb, openDb } from './db.js';
import { runSync } from './sync.js';

openDb();
const result = await runSync();
console.log(JSON.stringify(result, null, 2));
closeDb();
process.exit(result.errors?.length ? 1 : 0);
