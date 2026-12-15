/** The real timers, reminders and quest rows move into this page only while it is open. */
export function installUpgradeTasks(page: HTMLElement) {
  const doc = page.ownerDocument;
  page.innerHTML = `
    <section id="upgradeWork">
      <h3>Research &amp; Upgrades</h3>
      <p class="compact-no-timers">No active upgrades or research</p>
    </section>
    <section id="upgradeQuests">
      <h3>Quests <span id="upgradeQuestCount"></span></h3>
      <p id="upgradeQuestEmpty">Visit Town to unlock quests</p>
    </section>`;
  const work = page.querySelector("#upgradeWork")!;
  return (active: boolean) => {
    if (active === !page.hidden) return;
    const column = doc.getElementById("hudTimerColumn");
    if (column) {
      if (active) work.append(column);
      else doc.querySelector(".minimap-meta")?.append(column);
    }
    page.hidden = !active;
    if (active) page.scrollTop = 0;
    const win = doc.defaultView;
    if (win) win.dispatchEvent(new win.Event("wildstat:upgrade-tasks"));
  };
}
