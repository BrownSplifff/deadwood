import test from 'node:test';
import assert from 'node:assert/strict';
import { Player, PCFG } from '../js/player.js';

function createPlayer() {
  const world = { hgt: () => 0, resolve() {}, isWater: () => false, isToxicWater: () => false };
  return new Player(null, world, { step() {}, jump() {}, land() {} });
}

const run = { KeyW: true, ShiftLeft: true };
const move = { canMove: true };

for (const solo of [true,false]) {
  test((solo?'solo':'co-op')+' sprint lasts 12 seconds and refills in 3s resting or 5s walking',()=>{
    const p=createPlayer();
    p.reset({solo});
    for(let i=0;i<239;i++) p.update(.05,run,move);
    assert.ok(p.sprinting && p.stamina>0 && p.stamina<1);
    p.update(.05,run,move);
    assert.equal(p.stamina,0);
    assert.ok(p.exhausted);
    for(let i=0;i<60;i++) p.update(.05,{},move);
    assert.equal(p.stamina,PCFG.maxStamina);
    p.stamina=0;
    for(let i=0;i<100;i++) p.update(.05,{KeyW:true},move);
    assert.equal(p.stamina,PCFG.maxStamina);
    assert.ok(p.hspeed<=PCFG.walk+.001);
    p.update(.05,{Space:true},move);
    assert.equal(p.stamina,PCFG.maxStamina-PCFG.jumpCost);
    p.poison=2;
    p.update(.05,run,move);
    assert.equal(p.stamina,0);
  });
}
