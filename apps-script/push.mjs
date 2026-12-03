import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { buildAppsScript } from './build.mjs';

const claspConfigPath = resolve(process.cwd(), '.clasp.json');
const shouldDeploy = process.argv.includes('--deploy');

async function main() {
  await buildAppsScript();

  if (!existsSync(claspConfigPath)) {
    console.error(
      [
        'Chưa thấy file .clasp.json ở thư mục gốc dự án.',
        'Hãy tạo Google Sheet và dự án Apps Script trước theo hướng dẫn trong README.md:',
        '  1. clasp login',
        '  2. clasp create --type sheets --title "CTN – Danh mục" --rootDir apps-script/dist',
        'Sau đó chạy lại: npm run gas:push',
      ].join('\n'),
    );
    process.exit(1);
  }

  const pushResult = spawnSync('clasp', ['push', '-f'], {
    stdio: 'inherit',
    shell: true,
  });

  if (pushResult.status !== 0) {
    process.exit(pushResult.status ?? 1);
  }

  if (shouldDeploy) {
    const deployResult = spawnSync('clasp', ['deploy'], {
      stdio: 'inherit',
      shell: true,
    });
    if (deployResult.status !== 0) {
      process.exit(deployResult.status ?? 1);
    }
  }
}

main().catch((err) => {
  console.error('[gas:push] Lỗi:', err);
  process.exit(1);
});
