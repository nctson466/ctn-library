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
  return `deploy-${yyyy}${mm}${dd}-${hh}${min}`;
}

function runClaspCommand(commandLine, label) {
  console.log(`\n> ${commandLine}`);
  const result = spawnSync(commandLine, {
    shell: true,
    encoding: 'utf8',
  });

  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
  if (result.error) {
    console.error(`[gas:deploy] Lỗi khi chạy ${label}:`, result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`[gas:deploy] ${label} thất bại (mã thoát ${result.status ?? 1}).`);
    process.exit(result.status ?? 1);
  }

  return `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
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

  runClaspCommand('clasp push -f', 'clasp push');

  const rawDesc = process.argv.slice(2).join(' ').trim() || defaultDescription();
  const safeDesc = rawDesc.replace(/"/g, "'");
  const deployOut = runClaspCommand(
    `clasp deploy --deploymentId ${DEPLOYMENT_ID} --description "${safeDesc}"`,
    'clasp deploy',
  );

  const versionMatch = /@(\d+)/.exec(deployOut);
  if (versionMatch?.[1]) {
    console.log(`\nĐã cập nhật phiên bản ${versionMatch[1]}`);
  } else {
    console.log('\nĐã cập nhật phiên bản mới (kiểm tra số phiên bản trong kết quả clasp ở trên).');
  }
  console.log(`Link web: ${WEB_APP_URL}`);
}

main().catch((err) => {
  console.error('[gas:deploy] Lỗi:', err);
  process.exit(1);
});
