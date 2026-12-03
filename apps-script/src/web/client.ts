import { normalize } from '../../../src/shared/normalize';

const statusEl = document.getElementById('status');
if (statusEl) {
  statusEl.dataset.ready = normalize('Kho tài nguyên CTN');
}
