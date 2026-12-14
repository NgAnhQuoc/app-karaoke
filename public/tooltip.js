const tooltip = document.createElement('div');
tooltip.className = 'tooltip';
tooltip.setAttribute('role', 'tooltip');
document.body.appendChild(tooltip);
let tooltipTarget = null;

function hideTooltip() {
  tooltipTarget = null;
  tooltip.classList.remove('visible');
}

function showTooltip(target) {
  tooltipTarget = target;
  tooltip.textContent = target.dataset.tooltip;
  tooltip.classList.add('visible');
  const rect = target.getBoundingClientRect();
  const halfWidth = tooltip.offsetWidth / 2;
  const center = Math.min(window.innerWidth - halfWidth - 8, Math.max(halfWidth + 8, rect.left + rect.width / 2));
  const above = rect.top - tooltip.offsetHeight - 8;
  tooltip.style.left = `${center - halfWidth}px`;
  tooltip.style.top = `${above > 8 ? above : rect.bottom + 8}px`;
}

if (window.matchMedia('(hover: hover)').matches) {
  document.addEventListener('pointerover', (event) => {
    const target = event.target.closest('[data-tooltip]');
    if (target === tooltipTarget) return;
    if (target) showTooltip(target);
    else hideTooltip();
  });
  document.addEventListener('pointerdown', hideTooltip);
  document.addEventListener('scroll', hideTooltip, true);
  document.documentElement.addEventListener('pointerleave', hideTooltip);
  socket.on('state', hideTooltip);
}
