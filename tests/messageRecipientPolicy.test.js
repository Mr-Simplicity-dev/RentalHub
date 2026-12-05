const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const policy = require('../services/messageRecipientPolicy');
const { ALL_ADMIN_ROLES } = require('../config/utils/roleHierarchy');

test('Super Admin recipient roles contain all admin groups and customers once, including legacy aliases', () => {
  const roles = policy.roleOptions('super_admin');
  const values = roles.map(role => role.value);
  assert.equal(new Set(values).size, values.length);
  assert.equal(roles.filter(role => role.label === 'LGA Admin').length, 1);
  for (const role of [...ALL_ADMIN_ROLES,'tenant','landlord','marketing_agent','zonal_support_admin']) {
    assert.ok(values.includes(policy.canonicalRole(role)), role);
    assert.equal(policy.canSendMessage('super_admin',role,'general'),true,role);
  }
  assert.deepEqual(policy.databaseRoles(['lga_admin']),['lga_admin','admin']);
});

test('customers cannot message one another and department staff do not gain unrestricted messaging', () => {
  for (const [sender,receiver] of [['tenant','landlord'],['landlord','tenant'],['tenant','tenant'],['tenant','state_financial_admin'],['recruitment_admin','tenant'],['marketing_agent','landlord']]) {
    assert.equal(policy.canSendMessage(sender,receiver,'general'),false);
  }
  assert.equal(policy.canSendMessage('recruitment_admin','super_admin','general'),true);
  assert.equal(policy.canSendMessage('tenant','lga_admin','general'),true);
  assert.equal(policy.canSendMessage('lga_admin','super_admin','general'),false);
  assert.equal(policy.canSendMessage('lga_admin','super_admin','escalation'),true);
});

test('recipient endpoint filters old and new LGA accounts together and keeps raw email out of results', async () => {
  const users = [{id:2,full_name:'Old admin',user_type:'admin'},{id:3,full_name:'New admin',user_type:'lga_admin'},{id:4,full_name:'Tenant',user_type:'tenant'}];
  const calls = [];
  const module = {exports:{}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../services/messageService'),'utf8'), {
    module,exports:module.exports,require:name=>{
      if(name.includes('database'))return {query:async(sql,params)=>{calls.push({sql,params});return {rows:params ? users.filter(row=>params[1].includes(row.user_type)) : []};}};
      if(name==='./messageRecipientPolicy')return policy;
      if(name.includes('logger'))return {error(){},warn(){}};
      return {};
    }, console, process, setTimeout, clearTimeout,
  });
  const res={json(body){this.body=body;return this;},status(code){this.code=code;return this;}};
  await module.exports.getEligibleRecipients({user:{id:1,user_type:'super_admin'},query:{role:'lga_admin'},logger:{error(){}}},res);
  assert.equal(res.body.success,true);
  assert.deepEqual(Array.from(res.body.data,row=>row.id),[2,3]);
  assert.ok(res.body.recipient_roles.some(role=>role.value==='tenant'));
  const query=calls.find(call=>call.params);
  assert.match(query.sql,/u.deleted_at IS NULL/);
  assert.doesNotMatch(query.sql,/SELECT u.id, u.full_name, u.email/);
});
