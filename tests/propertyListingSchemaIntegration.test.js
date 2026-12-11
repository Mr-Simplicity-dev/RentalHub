const test = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const db = require('../config/middleware/database');
const { cloudinary } = require('../config/middleware/upload');
const propertyService = require('../services/propertyService');
const draftService = require('../services/propertyDraftService');
const fs = require('node:fs');
const path = require('node:path');

const response = () => ({
  statusCode: 200,
  body: null,
  set() { return this; },
  type() { return this; },
  send(body) { this.body=body;return this; },
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test('valid listing saves against landlord_id, links photos, retries once, and appears in My Properties', async () => {
  const pg = new PGlite();
  const originalQuery = db.query;
  const originalConnect = db.connect;
  const originalDestroy = cloudinary.uploader.destroy;
  const cleanedUploads = [];

  await pg.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY,
      user_type TEXT NOT NULL,
      full_name TEXT,
      assigned_state TEXT,
      identity_verified BOOLEAN NOT NULL DEFAULT FALSE
    );
    CREATE TABLE states (
      id INTEGER PRIMARY KEY,
      state_name TEXT NOT NULL,
      state_code TEXT NOT NULL
    );
    CREATE TABLE properties (
      id SERIAL PRIMARY KEY,
      landlord_id INTEGER NOT NULL REFERENCES users(id),
      state VARCHAR(120),
      state_id INTEGER NOT NULL REFERENCES states(id),
      city VARCHAR(100) NOT NULL,
      area VARCHAR(100) NOT NULL,
      full_address TEXT NOT NULL,
      latitude DECIMAL(10, 8),
      longitude DECIMAL(11, 8),
      property_type VARCHAR(50) NOT NULL,
      bedrooms INTEGER NOT NULL,
      bathrooms INTEGER NOT NULL,
      parking_spaces INTEGER NOT NULL DEFAULT 0,
      rent_amount DECIMAL(12, 2) NOT NULL,
      payment_frequency VARCHAR(20) DEFAULT 'yearly',
      title VARCHAR(255) NOT NULL,
      description TEXT,
      amenities JSONB DEFAULT '[]',
      structured_features JSONB DEFAULT '{}',
      is_available BOOLEAN DEFAULT TRUE,
      is_verified BOOLEAN DEFAULT FALSE,
      featured BOOLEAN DEFAULT FALSE,
      featured_until TIMESTAMPTZ,
      video_url VARCHAR(500),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE property_photos (
      id SERIAL PRIMARY KEY,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      photo_url VARCHAR(500) NOT NULL,
      is_primary BOOLEAN DEFAULT FALSE,
      upload_order INTEGER DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE payments (id SERIAL PRIMARY KEY);
    CREATE TABLE property_update_requests (
      id SERIAL PRIMARY KEY,
      property_id INTEGER NOT NULL REFERENCES properties(id),
      status TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE applications (
      id SERIAL PRIMARY KEY,
      property_id INTEGER NOT NULL REFERENCES properties(id)
    );
    CREATE TABLE reviews (
      id SERIAL PRIMARY KEY,
      property_id INTEGER NOT NULL REFERENCES properties(id),
      rating INTEGER NOT NULL
    );
    CREATE TABLE saved_properties (property_id INTEGER NOT NULL REFERENCES properties(id),tenant_id INTEGER NOT NULL);
    INSERT INTO users (id, user_type, identity_verified) VALUES (7, 'landlord', TRUE);
    INSERT INTO states (id, state_name, state_code) VALUES (1, 'Lagos', 'LA');
  `);
  await pg.exec(fs.readFileSync(path.join(__dirname,'../migrations/2068_property_listing_review_columns.sql'),'utf8'));
  await pg.exec(fs.readFileSync(path.join(__dirname,'../migrations/2072_property_tour_media_completion.sql'),'utf8'));

  const query = async (sql, params = []) => {
    const statement = String(sql);
    if (statement.split(';').filter((part) => part.trim()).length > 1) {
      await pg.exec(statement);
      return { rows: [], rowCount: 0 };
    }
    return pg.query(statement, params);
  };
  const client = {
    query,
    release() {},
  };
  db.query = query;
  db.connect = async () => client;
  cloudinary.uploader.destroy = async (publicId) => {
    cleanedUploads.push(publicId);
    return { result: 'ok' };
  };

  const landlordRequest = (body) => ({
    body,
    files: {
      images: [{
        path: 'https://test.invalid/landlord-photo.jpg',
        filename: 'test/listing-photo',
        mimetype: 'image/jpeg',
      }],
      video: [],
    },
    user: { id: 7, user_type: 'landlord' },
    query: {},
    params: {},
    logger: { error() {} },
  });

  try {
    const ownerColumns = (await pg.query(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_name = 'properties'
         AND column_name IN ('landlord_id', 'user_id')
       ORDER BY column_name`
    )).rows.map((row) => row.column_name);
    assert.deepEqual(ownerColumns, ['landlord_id']);

    const captureResponse = response();
    await propertyService.createPropertyImageCaptureSession(
      { user: { id: 7 }, logger: { error() {} } },
      captureResponse
    );
    assert.equal(captureResponse.statusCode, 200);
    const captureToken = captureResponse.body.data.token;

    const validBody = {
      state_id: '1',
      state: 'Lagos',
      lga_name: 'Ikeja',
      city: 'Ikeja',
      area: 'Allen Avenue',
      full_address: '10 Allen Avenue, Ikeja, Lagos',
      latitude: '6.6018',
      longitude: '3.3515',
      property_type: 'apartment',
      bedrooms: '2',
      bathrooms: '1',
      parking_spaces: '1',
      rent_amount: '1200000',
      payment_frequency: 'yearly',
      title: 'Integration test listing',
      description: 'A complete, isolated listing submission.',
      amenities: '[]',
      structured_features: '{}',
      submission_key: 'valid-listing-submit-key-2026',
      image_capture_source: 'live_camera',
      image_capture_tokens: JSON.stringify([captureToken]),
    };

    const failedSaveResponse = response();
    await propertyService.createProperty(
      landlordRequest({ ...validBody, rent_amount: 'not-a-number' }),
      failedSaveResponse
    );
    assert.equal(failedSaveResponse.statusCode, 500);
    assert.equal(failedSaveResponse.body.success, false);
    assert.equal(Number((await pg.query('SELECT COUNT(*) FROM properties')).rows[0].count), 0);
    assert.equal(Number((await pg.query('SELECT COUNT(*) FROM property_photos')).rows[0].count), 0);
    assert.equal(
      (await pg.query('SELECT consumed_at FROM property_capture_tickets')).rows[0].consumed_at,
      null
    );

    const submittedResponse = response();
    await propertyService.createProperty(landlordRequest(validBody), submittedResponse);
    assert.equal(submittedResponse.statusCode, 201);
    assert.equal(submittedResponse.body.success, true);

    const saved = (await pg.query(
      `SELECT id, landlord_id, status, is_verified
       FROM properties`
    )).rows[0];
    assert.equal(Number(saved.landlord_id), 7);
    assert.equal(saved.status, 'pending');
    assert.equal(saved.is_verified, false);

    const photos = (await pg.query(
      `SELECT property_id, photo_url, is_primary
       FROM property_photos`
    )).rows;
    assert.equal(photos.length, 1);
    assert.equal(Number(photos[0].property_id), Number(saved.id));
    assert.equal(photos[0].photo_url, 'https://test.invalid/landlord-photo.jpg');
    assert.equal(photos[0].is_primary, true);

    const retryResponse = response();
    await propertyService.createProperty(landlordRequest(validBody), retryResponse);
    assert.equal(retryResponse.statusCode, 200);
    assert.equal(retryResponse.body.already_submitted, true);
    assert.equal(Number((await pg.query('SELECT COUNT(*) FROM properties')).rows[0].count), 1);
    assert.equal(Number((await pg.query('SELECT COUNT(*) FROM property_photos')).rows[0].count), 1);

    const myPropertiesResponse = response();
    await propertyService.getMyProperties(
      landlordRequest({}),
      myPropertiesResponse
    );
    assert.equal(myPropertiesResponse.body.success, true);
    assert.equal(myPropertiesResponse.body.data.length, 1);
    assert.equal(Number(myPropertiesResponse.body.data[0].id), Number(saved.id));
    assert.equal(myPropertiesResponse.body.data[0].primary_photo, photos[0].photo_url);
    assert.equal(myPropertiesResponse.body.data[0].tour_status, null);
    await pg.query("INSERT INTO property_tour_jobs(property_id,status) VALUES($1,'pending')", [saved.id]);
    const preparing = response();
    await propertyService.getMyProperties(landlordRequest({}), preparing);
    assert.equal(preparing.body.data[0].tour_status, 'pending');
    assert.equal(Number(myPropertiesResponse.body.data[0].photo_count), 1);
    assert.deepEqual(cleanedUploads, ['test/listing-photo', 'test/listing-photo']);

    const stagedSession = response();
    await propertyService.createPropertyImageCaptureSession({ user: { id: 7 }, logger: { error() {} } }, stagedSession);
    assert.equal(stagedSession.body.data.expires_in_seconds, 3600);
    const stagedToken = stagedSession.body.data.token;
    const stageRequest = (filename) => ({ ...landlordRequest({ capture_token: stagedToken }), files: [{ path: 'https://test.invalid/staged-photo.jpg', filename, mimetype: 'image/jpeg' }] });
    const stageResponse = response();
    await propertyService.stagePropertyPhoto(stageRequest('test/staged-photo'), stageResponse);
    assert.equal(stageResponse.body.success, true);
    const duplicateStage = response();
    await propertyService.stagePropertyPhoto(stageRequest('test/duplicate-stage'), duplicateStage);
    assert.equal(duplicateStage.body.success, true);
    assert.ok(cleanedUploads.includes('test/duplicate-stage'));
    assert.ok(!cleanedUploads.includes('test/staged-photo'));

    await pg.exec(fs.readFileSync(path.join(__dirname,'../migrations/2066_private_property_drafts.sql'),'utf8'));
    const draftPayload={submissionKey:'draft-listing-key-2026',form:{title:'Unfinished listing',amenities:'Borehole'},structuredFeatures:{},media:[{id:'photo-draft-media-2026',kind:'photo',token:stagedToken,mimeType:'image/jpeg',name:'photo.jpg',expiresAt:Date.now()+60000}]};
    const draftReq=(body={},params={},file)=>({...landlordRequest(body),params,file});
    const savedDraft=response();await draftService.save(draftReq({actor:'7',scope:'7',revision:0,draft:draftPayload}),savedDraft);
    assert.equal(savedDraft.body.success,true);assert.equal(savedDraft.body.data.revision,1);
    const staleDraft=response();await draftService.save(draftReq({actor:'7',scope:'7',revision:0,draft:draftPayload}),staleDraft);assert.equal(staleDraft.statusCode,409);
    const wrongActor=response();await draftService.save(draftReq({actor:'8',scope:'7',revision:1,draft:draftPayload}),wrongActor);assert.equal(wrongActor.statusCode,409);
    const jpeg=Buffer.from([255,216,255,224,1,2,3]);
    const uploaded=response();await draftService.upload(draftReq({actor:'7',submission_key:draftPayload.submissionKey},{mediaId:draftPayload.media[0].id},{mimetype:'image/jpeg',size:jpeg.length,buffer:jpeg}),uploaded);assert.equal(uploaded.body.success,true);
    const loaded=response();await draftService.get(draftReq(),loaded);assert.equal(loaded.body.data.form.title,'Unfinished listing');assert.deepEqual(loaded.body.data.uploadedMedia,[draftPayload.media[0].id]);
    const downloaded=response();await draftService.download(draftReq({}, {mediaId:draftPayload.media[0].id}),downloaded);assert.deepEqual(Buffer.from(downloaded.body),jpeg);
    const unauthorized=response();await draftService.download({...draftReq({}, {mediaId:draftPayload.media[0].id}),user:{id:999,user_type:'landlord'}},unauthorized);assert.equal(unauthorized.statusCode,404);
    const removed=response();await draftService.remove(draftReq({actor:'7',scope:'7',revision:1,submissionKey:draftPayload.submissionKey}),removed);assert.equal(removed.body.success,true);assert.equal(Number((await pg.query('SELECT COUNT(*) FROM property_listing_draft_media')).rows[0].count),0);
    await pg.exec(fs.readFileSync(path.join(__dirname,'../migrations/2067_shortlet_property_type.sql'),'utf8'));
    const stagedBody = { ...validBody, property_type: 'short_let', submission_key: 'staged-listing-submit-key-2026', image_capture_tokens: JSON.stringify([stagedToken]), staged_photos: 'true' };
    const stagedRequest = { ...landlordRequest(stagedBody), files: {} };
    const stagedResult = response();
    await propertyService.createProperty(stagedRequest, stagedResult);
    assert.equal(stagedResult.statusCode, 201);
    assert.equal(stagedResult.body.data.property_type, 'short_let');
    assert.equal(stagedResult.body.data.status, 'pending');
    const stagedId = stagedResult.body.data.id;
    const statusResult = response();
    await propertyService.getPropertySubmission({ ...stagedRequest, params: { submissionKey: stagedBody.submission_key } }, statusResult);
    assert.equal(statusResult.body.data.id, stagedId);
    const stagedRetry = response();
    await propertyService.createProperty(stagedRequest, stagedRetry);
    assert.equal(stagedRetry.body.already_submitted, true);
    assert.equal(Number((await pg.query('SELECT COUNT(*) FROM properties')).rows[0].count), 2);
    assert.ok(!cleanedUploads.includes('test/staged-photo'));
    const actionReq=(body={},params={},user={id:7,user_type:'landlord'})=>({...landlordRequest(body),params,user});
    const pendingPause=response();await propertyService.toggleAvailability(actionReq({is_available:true},{propertyId:stagedId}),pendingPause);assert.equal(pendingPause.statusCode,409);
    const approved = await pg.query(`UPDATE properties SET is_verified=TRUE,status='available',verified_by=$2,verified_at=NOW() WHERE id=$1 AND deleted_at IS NULL RETURNING status,is_verified`,[stagedId,7]);
    assert.equal(approved.rows[0].status,'available');assert.equal(approved.rows[0].is_verified,true);
    await pg.query('INSERT INTO saved_properties(property_id,tenant_id) VALUES($1,999)',[stagedId]);
    const paused=response();await propertyService.toggleAvailability(actionReq({is_available:false},{propertyId:stagedId}),paused);assert.equal(paused.body.data.is_available,false);
    const repeatedPause=response();await propertyService.toggleAvailability(actionReq({is_available:false},{propertyId:stagedId}),repeatedPause);assert.equal(repeatedPause.body.data.is_available,false);
    assert.equal(Number((await pg.query('SELECT COUNT(*) FROM saved_properties')).rows[0].count),1);
    await pg.query("INSERT INTO users(id,user_type,assigned_state) VALUES(8,'agent','Lagos')");
    await pg.query('INSERT INTO landlord_agents(landlord_user_id,agent_user_id) VALUES(7,8)');
    const agentActivated=response();await propertyService.toggleAvailability(actionReq({is_available:true},{propertyId:stagedId},{id:8,user_type:'agent'}),agentActivated);assert.equal(agentActivated.body.data.is_available,true);
    const stranger=response();await propertyService.unlistProperty(actionReq({},{id:stagedId},{id:999,user_type:'landlord'}),stranger);assert.equal(stranger.statusCode,404);
    const unlisted=response();await propertyService.unlistProperty(actionReq({},{id:stagedId},{id:8,user_type:'agent'}),unlisted);assert.equal(unlisted.body.data.is_available,false);
    assert.equal(Number((await pg.query('SELECT COUNT(*) FROM saved_properties')).rows[0].count),0);
    assert.equal(Number((await pg.query('SELECT COUNT(*) FROM properties WHERE id=$1',[stagedId])).rows[0].count),1);
    const rejected = await pg.query(`UPDATE properties SET status='rejected',is_verified=FALSE,rejection_reason=$2 WHERE id=$1 AND deleted_at IS NULL RETURNING status,is_verified`,[stagedId,'Isolated review test']);
    assert.equal(rejected.rows[0].status,'rejected');assert.equal(rejected.rows[0].is_verified,false);
  } finally {
    db.query = originalQuery;
    db.connect = originalConnect;
    cloudinary.uploader.destroy = originalDestroy;
    await pg.close();
  }
});
