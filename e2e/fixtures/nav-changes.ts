import type { Page } from '@playwright/test';

interface NavChange {
  atMs: number;
  type: MutationRecordType;
  target: string;
  attribute?: string;
  from?: string | null;
  to?: string | null;
  added?: string[];
  removed?: string[];
}

/**
 * OI-B10: starts recording DOM changes in and of the office navigation (`#office-nav`), and the URL. Call the returned
 * function after the axe scan to stop and read what was recorded.
 */
export async function recordNavChanges(page: Page) {
  const recorder = await page.evaluateHandle(() => {
    const started = performance.now();
    const urlBefore = location.href;
    const changes: NavChange[] = [];
    const describe = (node: Node) =>
      (node instanceof Element ? node.outerHTML : `${node.nodeName} ${node.textContent ?? ''}`).slice(0, 300);
    const isNav = (node: Node) =>
      node instanceof Element && (node.id === 'office-nav' || node.querySelector('#office-nav') !== null);
    const add = (records: MutationRecord[]) => {
      for (const record of records) {
        const element = record.target instanceof Element ? record.target : record.target.parentElement;
        const inside = element?.closest('#office-nav');
        if (!inside && ![...record.addedNodes, ...record.removedNodes].some(isNav)) continue;
        const attribute = record.attributeName ?? undefined;
        changes.push({
          atMs: Math.round(performance.now() - started),
          type: record.type,
          target: element ? `<${element.localName} class="${element.getAttribute('class') ?? ''}">` : '',
          ...(attribute && { attribute, from: record.oldValue, to: element?.getAttribute(attribute) }),
          ...(record.type === 'characterData' && { from: record.oldValue, to: record.target.textContent }),
          ...(record.addedNodes.length > 0 && { added: [...record.addedNodes].map(describe) }),
          ...(record.removedNodes.length > 0 && { removed: [...record.removedNodes].map(describe) }),
        });
      }
    };
    const observer = new MutationObserver(add);
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeOldValue: true,
      characterData: true,
      characterDataOldValue: true,
    });
    return {
      stop() {
        add(observer.takeRecords());
        observer.disconnect();
        return { urlBefore, urlAfter: location.href, navChanges: changes };
      },
    };
  });
  return async () => {
    const recorded = await recorder.evaluate((running) => running.stop());
    await recorder.dispose();
    return recorded;
  };
}
