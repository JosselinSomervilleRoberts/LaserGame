import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gameControlReady43} from '../scripts/real-source.mjs';

const proof=()=>({controlVersion:3,firmware:'4.3',hostPlayer:1,mainPlayer:1,mainReady:true,
  arena:{teamPolicy:'all-teams'},meta:{teamPolicy:'zero-is-solo'},devices:[]});
test('new control proof is explicit and can finish a legacy descriptor under a migrated arena',()=>{
  assert.equal(gameControlReady43(proof()),true);
  for(const change of [{controlVersion:2},{firmware:'4.2'},{firmware:'9999.99'},{firmware:'bad'},
    {hostPlayer:0},{mainPlayer:10},{mainReady:false},{mainReady:undefined},{arena:{teamPolicy:'zero-is-solo'}},{arena:{}}])
    assert.equal(gameControlReady43({...proof(),...change}),false);
});
test('a follower API cannot claim current controls while Main is old, stale or unknown',()=>{
  const data={...proof(),mainPlayer:9,devices:[{kind:'gun',id:9,online:true,statusFresh:true,protocol:5,firmwareCode:403}]};
  assert.equal(gameControlReady43(data),true);
  for(const change of [{online:false},{statusFresh:false},{protocol:4},{firmwareCode:402},{firmwareCode:'403'}])
    assert.equal(gameControlReady43({...data,devices:[{...data.devices[0],...change}]}),false);
  assert.equal(gameControlReady43({...data,devices:[]}),false);
});
