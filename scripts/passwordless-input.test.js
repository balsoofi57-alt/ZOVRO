'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {normalizeUSPhone,validCode}=require('../passwordless-input');
test('normalizes US phone formats',()=>{for(const v of ['3135551234','+1 (313) 555-1234','1-313-555-1234'])assert.equal(normalizeUSPhone(v),'+13135551234');});
test('rejects malformed or unsupported numbers',()=>{for(const v of ['',null,'+44 3135551234','313555123','abc3135551234','+13130551234'])assert.equal(normalizeUSPhone(v),null);});
test('accepts six digit codes including leading zero',()=>{assert.equal(validCode('012345'),true);for(const v of ['12345','1234567','12a456',''])assert.equal(validCode(v),false);});
