'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('../lib/config');

const dir = path.join(__dirname, '..', '..', 'workflows');

test('Konfiguration: OLLAMA_TASK benennt den Aufrufer, ohne Angabe gilt cli', () => {
  assert.equal(loadConfig({ OLLAMA_URL: 'http://x' }).task, 'cli');
  assert.equal(loadConfig({ OLLAMA_URL: 'http://x', OLLAMA_TASK: 'nachweise erkennen' }).task, 'nachweise%20erkennen');
});

test('Workflows: jeder Aufruf mit GPU-Last nennt den Workflow', () => {
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.json'))) {
    const slug = file.slice(0, -5);
    const { nodes } = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    for (const node of nodes) {
      const { command = '', url = '', jsCode = '' } = node.parameters;
      if (/cli\.js (chat|auskunft)(?![-\w])/.test(command)) {
        assert.ok(command.includes(`OLLAMA_TASK=${slug} `), `${file}: ${node.name}`);
      }
      for (const call of `${url}\n${jsCode}`.match(/\/api\/(chat|generate)(\?task=[\w-]+)?/g) || []) {
        assert.ok(call.endsWith(`?task=${slug}`), `${file}: ${node.name}`);
      }
    }
  }
});
