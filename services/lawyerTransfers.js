const db = require('../config/middleware/database');
const { zoneForState, canonicalZone } = require('../config/utils/territorialZones');

const roles = new Set(['state_lawyer','zonal_lawyer','super_lawyer','super_admin']);
const lawyerRoles = ['lawyer','state_lawyer','zonal_lawyer','super_lawyer'];
const stateKey = value => ['fct','abuja','federal capital territory'].includes(String(value||'').trim().toLowerCase())
  ? 'fct' : String(value||'').trim().toLowerCase();
const problem = (status,message) => Object.assign(new Error(message),{status});
const canPropose = user => roles.has(user?.user_type);
const canSeeState = (user,state) => {
  if (['super_admin','super_lawyer'].includes(user.user_type)) return true;
  if (user.user_type==='state_lawyer') return Boolean(stateKey(state)&&stateKey(user.assigned_state)===stateKey(state));
  const zone=canonicalZone(user.assigned_zone);
  return Boolean(zone&&zone===zoneForState(state));
};
const allowedTarget = (lawyer, customer) => {
  if (lawyer.user_type==='super_lawyer') return true;
  if (lawyer.user_type==='zonal_lawyer') {
    const zone=canonicalZone(lawyer.assigned_zone);
    return Boolean(zone&&zone===zoneForState(customer.state));
  }
  if (!stateKey(customer.state)||stateKey(customer.state)!==stateKey(lawyer.assigned_state)) return false;
  const lga=String(lawyer.assigned_lga||lawyer.assigned_city||'').trim().toLowerCase();
  return lawyer.user_type==='state_lawyer'||!lga||lga===String(customer.lga||'').trim().toLowerCase();
};

async function lookup(client,customerId,lock=false) {
  const { rows } = await client.query(`SELECT u.id, u.full_name, COALESCE(s.state_name,u.assigned_state) AS state,
    COALESCE(u.preferred_lga_name,u.assigned_lga,u.assigned_city) AS lga
    FROM users u LEFT JOIN states s ON s.id=u.preferred_state_id
    WHERE u.id=$1 AND u.user_type IN ('tenant','landlord') AND u.is_active AND u.deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM payments p WHERE p.user_id=u.id AND p.payment_type='lawyer_access_fee' AND p.payment_status='completed')
    ${lock?'FOR UPDATE OF u':''}`,[customerId]);
  return rows[0];
}
async function current(client,id,lock=false) {
  const { rows } = await client.query(`SELECT a.id,a.lawyer_user_id,u.full_name,u.user_type
    FROM legal_authorizations a JOIN users u ON u.id=a.lawyer_user_id WHERE a.client_user_id=$1
    AND a.property_id IS NULL AND a.status='active' AND a.granted_by=a.lawyer_user_id
    ORDER BY a.created_at DESC,a.id DESC LIMIT 2 ${lock?'FOR UPDATE OF a':''}`,[id]);
  if(rows.length>1)throw problem(409,'This customer has more than one active platform assignment. Review the records first.');
  return rows[0];
}
async function eligible(client,customer,target=null) {
  const { rows }=await client.query(`SELECT DISTINCT u.id,u.full_name,u.user_type,u.assigned_state,u.assigned_lga,u.assigned_city,u.assigned_zone
    FROM users u JOIN platform_lawyers p ON p.lawyer_user_id=u.id AND p.is_active=TRUE
    WHERE u.user_type=ANY($1::text[]) AND u.deleted_at IS NULL AND u.is_active=TRUE AND u.account_suspended_at IS NULL
    AND ($2::int IS NULL OR u.id=$2) ORDER BY u.full_name,u.id`,[lawyerRoles,target]);
  return rows.filter(l=>allowedTarget(l,customer));
}
const dashboardPath = role => ({ state_lawyer: '/lawyer/state', zonal_lawyer: '/lawyer/zonal', super_lawyer: '/lawyer/super' })[role] || '/lawyer';
const assertRole=user=>{if(!canPropose(user))throw problem(403,'Lawyer assignment access is restricted.');};
async function getCandidates(user,id,client=db) {
  assertRole(user);
  const customer=await lookup(client,id);
  if(!customer||!canSeeState(user,customer.state))throw problem(404,'Eligible customer not found in your area.');
  const assigned=await current(client,id);
  const lawyers=(await eligible(client,customer)).filter(l=>l.id!==assigned?.lawyer_user_id).map(({id,full_name,user_type})=>({id,full_name,user_type}));
  return { customer, assigned:assigned||null, lawyers };
}
async function list(user,client=db) {
  assertRole(user);
  const { rows }=await client.query(`SELECT t.id,t.client_user_id,t.client_state,t.status,t.reason,t.decision_note,t.created_at,t.reviewed_at,
    c.full_name AS client_name,old.full_name AS previous_lawyer,next.full_name AS proposed_lawyer
    FROM platform_lawyer_transfer_requests t JOIN users c ON c.id=t.client_user_id
    LEFT JOIN users old ON old.id=t.from_lawyer_id JOIN users next ON next.id=t.to_lawyer_id
    WHERE ($1::boolean OR t.requested_by=$2) ORDER BY (t.status='pending') DESC,t.created_at DESC LIMIT 100`,[user.user_type==='super_admin',user.id]);
  return rows.filter(row=>canSeeState(user,row.client_state));
}
async function propose(user,id,target,note,client=db) {
  const data=await getCandidates(user,id,client);
  if(!data.lawyers.some(l=>l.id===target))throw problem(400,'Select an eligible platform lawyer in the customer’s area.');
  try{
    const { rows }=await client.query(`INSERT INTO platform_lawyer_transfer_requests
      (client_user_id,client_state,from_authorization_id,from_lawyer_id,to_lawyer_id,requested_by,reason)
      VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,status`,[id,data.customer.state,data.assigned?.id||null,data.assigned?.lawyer_user_id||null,target,user.id,note]);
    return rows[0];
  }catch(error){if(error.code==='23505')throw problem(409,'This customer already has an assignment waiting for review.');throw error;}
}
async function review(user,id,decision,note,database=db) {
  if(user.user_type!=='super_admin')throw problem(403,'Super Admin approval is required.');
  const client=await database.connect();
  try{
    await client.query('BEGIN');
    const request=(await client.query('SELECT * FROM platform_lawyer_transfer_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if(!request||request.status!=='pending')throw problem(409,'This assignment request is no longer pending.');
    if(decision==='approved'){
      const customer=await lookup(client,request.client_user_id,true);
      const previous=await current(client,request.client_user_id,true);
      if(!customer||(previous?.id||null)!==request.from_authorization_id||stateKey(request.client_state)!==stateKey(customer.state))throw problem(409,'The customer or assignment changed. Reject this request and start a new one.');
      const [target] = await eligible(client,customer,request.to_lawyer_id);
      if(!target)throw problem(409,'The proposed lawyer is no longer eligible.');
      if(previous)await client.query("UPDATE legal_authorizations SET status='revoked',revoked_at=NOW() WHERE id=$1",[previous.id]);
      await client.query("INSERT INTO legal_authorizations(property_id,client_user_id,lawyer_user_id,granted_by,status) VALUES(NULL,$1,$2,$2,'active')",[request.client_user_id,request.to_lawyer_id]);
      await client.query(`INSERT INTO notifications (user_id,type,title,message,link,dedup_key)
        VALUES ($1,'lawyer_assignment','Platform client assigned','A platform client has been assigned to you. Open your dashboard to see your client list.',$3,$2)
        ON CONFLICT DO NOTHING`,[request.to_lawyer_id,'lawyer-transfer-in:'+id,dashboardPath(target.user_type)]);
      if(previous)await client.query(`INSERT INTO notifications (user_id,type,title,message,link,dedup_key)
        VALUES ($1,'lawyer_assignment','Platform client reassigned','A standing client assignment was transferred. Check your dashboard for your current assignments.',$3,$2)
        ON CONFLICT DO NOTHING`,[previous.lawyer_user_id,'lawyer-transfer-out:'+id,dashboardPath(previous.user_type)]);
    }
    const result=await client.query('UPDATE platform_lawyer_transfer_requests SET status=$2,decision_note=$3,reviewed_by=$4,reviewed_at=NOW() WHERE id=$1 RETURNING id,status',[id,decision,note,user.id]);
    await client.query('COMMIT');
    return result.rows[0];
  }catch(error){await client.query('ROLLBACK');throw error;}
  finally{client.release();}
}
module.exports={canPropose,list,getCandidates,propose,review};
