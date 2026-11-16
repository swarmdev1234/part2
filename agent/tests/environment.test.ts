import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { EnvironmentManager } from '../src/environment/environment.manager.js';

describe('EnvironmentManager', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'swarmdev-env-test-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  });

  it('detects nodejs project when package.json is present', async () => {
    await fs.writeFile(path.join(tempDir, 'package.json'), '{}');
    const mgr = new EnvironmentManager(tempDir);
    const type = await mgr.detectProjectType();
    expect(type).toBe('nodejs');
  });

  it('detects python project when requirements.txt is present', async () => {
    await fs.writeFile(path.join(tempDir, 'requirements.txt'), 'pytest==7.0.0');
    const mgr = new EnvironmentManager(tempDir);
    const type = await mgr.detectProjectType();
    expect(type).toBe('python');
  });

  it('detects go project when go.mod is present', async () => {
    await fs.writeFile(path.join(tempDir, 'go.mod'), 'module example.com/app');
    const mgr = new EnvironmentManager(tempDir);
    const type = await mgr.detectProjectType();
    expect(type).toBe('go');
  });

  it('detects rust project when Cargo.toml is present', async () => {
    await fs.writeFile(path.join(tempDir, 'Cargo.toml'), '[package]\nname = "app"');
    const mgr = new EnvironmentManager(tempDir);
    const type = await mgr.detectProjectType();
    expect(type).toBe('rust');
  });

  it('defaults to generic when no manifests found', async () => {
    const mgr = new EnvironmentManager(tempDir);
    const type = await mgr.detectProjectType();
    expect(type).toBe('generic');
  });
});
