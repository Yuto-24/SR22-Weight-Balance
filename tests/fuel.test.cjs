'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Balance = require('../web/balance.js');

const nav = burn => ({burnMode:'nav', burn});
const time = minutes => ({burnMode:'time', hours: String(Math.floor(minutes/60)), minutes: String(minutes%60)});

test('NAV B/O rounds each leg up to tenths without advancing exact tenths', () => {
  for (const [value, expected] of [
    ['0',0], ['0.000001',0.1], ['8.199999',8.2], ['8.200000',8.2],
    ['8.200001',8.3], ['8.25',8.3], ['8.999999',9], ['90',90],
  ]) assert.equal(Balance.fuelUsed(nav(value)), expected, value);
});

test('FLT TIME rounds once after converting whole minutes at 16.5 US gal/h', () => {
  // At this rate, four minutes use eleven tenths of a gallon.
  for (let min = 0; min <= 1440; min++)
    assert.equal(Balance.fuelUsed(time(min)), Math.ceil(min * 11 / 4) / 10, String(min));
  assert.throws(() => Balance.fuelUsed({...time(0), minutes:'60'}));
});

test('selected method controls fuel, shortage checks, weight and moment', () => {
  const base = {empty:'2300', index:'318', seat0:'150', seat1:'0', seat2:'0', seat3:'0', bag:'0', fuel:'8.2', taxi:'no'};
  for (const method of [{...time(120), ...nav('8.25')}, {...nav('0'), ...time(30)}]) {
    const input = {...base, ...method};
    const short = Balance.calculate(input, {partial:true});
    assert.equal(short.burn, 8.3);
    assert.equal(short.remaining, undefined);
    assert.match(short.incomplete, /超えています/);
    assert.ok(!short.rows.some(r => r.phase === 'landing'));
    assert.throws(() => Balance.calculate(input), /超えています/);
    const exact = Balance.calculate({...input, fuel:'9.8', taxi:'yes'});
    assert.equal(exact.remaining, 0);
    const phase = key => exact.rows.find(r => r.phase === key);
    assert.equal(phase('landing').weight, phase('zero').weight);
    assert.equal(phase('landing').index, phase('zero').index);
    assert.equal(phase('takeoff').weight, phase('zero').weight + 49.8);
    assert.equal(phase('landing').cg, phase('zero').cg);
  }
});
