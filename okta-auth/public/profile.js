// User profile fields are data. Never interpret them as HTML.
function renderUserProfile(container, user) {
  const table = document.createElement('table');
  for (const [label, value] of [
    ['Display name', user.displayName],
    ['Email address', user.email],
    ['Unique ID', user.uid],
  ]) {
    const row = document.createElement('tr');
    const heading = document.createElement('th');
    heading.scope = 'row';
    heading.textContent = label;
    const cell = document.createElement('td');
    cell.textContent = value == null ? '' : String(value);
    row.append(heading, cell);
    table.append(row);
  }
  container.replaceChildren(table);
}
