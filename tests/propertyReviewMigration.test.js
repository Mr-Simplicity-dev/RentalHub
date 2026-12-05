const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');

test('review migration preserves existing verified flags and provides every admin review column',async()=>{
  const pg=new PGlite();
  try {
    await pg.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY);INSERT INTO users VALUES(1);CREATE TABLE properties(id INTEGER PRIMARY KEY,is_verified BOOLEAN,is_available BOOLEAN);INSERT INTO properties VALUES(1,true,true),(2,false,true),(3,true,false),(4,NULL,true);`);
    const migration=fs.readFileSync(path.join(__dirname,'../migrations/2068_property_listing_review_columns.sql'),'utf8');
    await pg.exec(migration);
    assert.deepEqual((await pg.query('SELECT id,status,is_verified,is_available FROM properties ORDER BY id')).rows.map(row=>[row.id,row.status,row.is_verified,row.is_available]),[[1,'available',true,true],[2,'pending',false,true],[3,'available',true,false],[4,'pending',null,true]]);
    await pg.query("UPDATE properties SET status='rejected',rejection_reason='Review test' WHERE id=2");
    await pg.exec(migration);
    assert.equal((await pg.query('SELECT status FROM properties WHERE id=2')).rows[0].status,'rejected');
    await pg.query("UPDATE properties SET status='available',is_verified=true,verified_by=1,verified_at=NOW() WHERE id=2 AND deleted_at IS NULL");
    assert.equal((await pg.query('SELECT status FROM properties WHERE id=2')).rows[0].status,'available');
  } finally {await pg.close();}
});
