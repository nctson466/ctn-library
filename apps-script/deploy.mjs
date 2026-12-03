import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { buildAppsScript } from './build.mjs';

export const DEPLOYMENT_ID =
  'AKfycbxAcdRcL5DAqj4rLHw24xVAX5Uqpy-2xS67cVSZuZECPWLhCVzAzA3bQ997hx4XC2yfwg';

export const WEB_APP_URL = `https://script.google.com/macros/s/${DEPLOYMENT_ID}/exec`;

function defaultDescription() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `deploy ${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

async function main() {
  await buildAppsScript();

  const claspConfigPath = resolve(process.cwd(), '.clasp.json');
  if (!existsSync(claspConfigPath)) {
    console.error(
      [
        'Chưa thấy file .clasp.json ở thư mục gốc dự án.',
        'Hãy cấu hình clasp trước theo hướng dẫn trong README.md rồi chạy lại: npm run gas:deploy',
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

  const description = process.argv.slice(2).join(' ').trim() || defaultDescription();
  const deployResult = spawnSync(
    'clasp',
    ['deploy', '--deploymentId', DEPLOYMENT_ID, '--description', description],
    {
      stdio: 'inherit',
      shell: true,
    },
  );
  if (deployResult.status !== 0) {
    process.exit(deployResult.status ?? 1);
  }

  console.log(`\nĐã cập nhật Web App (giữ nguyên link): ${WEB_APP_URL}`);
}

main().catch((err) => {
  console.error('[gas:deploy] Lỗi:', err);
  process.exit(1);
});
