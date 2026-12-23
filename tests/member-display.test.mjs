import test from 'node:test';
import assert from 'node:assert/strict';
import {demoReturnDisplay,demoSyncDisplay,MEMBER_REFRESH_MS} from '../lib/member-display.ts';
test('member directory refresh interval is 30 seconds',()=>assert.equal(MEMBER_REFRESH_MS,30000));
test('account equity return formats +/- and does not invent an unknown return',()=>{
 assert.deepEqual(demoReturnDisplay(0.001329590856),{text:'+0.0013%',className:'positive'});
 assert.deepEqual(demoReturnDisplay(-1.23456),{text:'-1.2346%',className:'negative'});
 assert.deepEqual(demoReturnDisplay(0),{text:'0.0000%',className:'muted'});
 assert.deepEqual(demoReturnDisplay(null),{text:'미연동',className:'muted'});
 assert.equal(demoReturnDisplay(NaN).className,'muted');
 assert.equal(demoReturnDisplay(-0.000001).text,'0.0000%');
});
test('member sync timestamp handles Seoul time and missing/invalid dates',()=>{
 assert.match(demoSyncDisplay('2026-12-23T06:02:51Z'),/15:02:51/);
 assert.equal(demoSyncDisplay(null),'—');
 assert.equal(demoSyncDisplay('invalid'),'—');
});
