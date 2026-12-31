/* eslint-disable no-undef */
// Logic for the manual duplicate-resolution dialog.

var DupResolve = {
  params: null,

  onLoad() {
    this.params = window.arguments[0];
    document.addEventListener("dialogaccept", event => {
      if (!this.onAccept()) event.preventDefault();
    });
    document.addEventListener("dialogcancel", () => this.onCancel());
    const doc = document;

    doc.getElementById("dup-item-title").textContent =
      "Item: " + (this.params.itemTitle || "(untitled)");

    const list = doc.getElementById("dup-list");
    const members = this.params.members;

    // Keep everything by default; removal is an explicit review choice.
    if (this.params.dryRun) {
      doc.getElementById("dup-intro").textContent =
        "Dry run: preview your selection. No attachments or annotations will change.";
    }

    for (const m of members) {
      const row = doc.createXULElement("vbox");
      row.className = "dup-row";
      row.style.border = "1px solid #ccc";
      row.style.borderRadius = "6px";
      row.style.padding = "8px";
      row.style.marginBottom = "8px";

      const header = doc.createXULElement("hbox");
      header.align = "center";

      const keepCheck = doc.createXULElement("checkbox");
      keepCheck.setAttribute("label", "Keep");
      keepCheck.id = "keep-" + m.id;
      keepCheck.checked = true;
      header.appendChild(keepCheck);

      const name = doc.createXULElement("description");
      name.style.fontWeight = "bold";
      name.style.marginLeft = "8px";
      name.textContent = m.filename || "(no filename)";
      header.appendChild(name);

      row.appendChild(header);

      // Show the descriptive metadata that may distinguish identical files.
      for (const value of [m.title, m.url, m.accessDate && "Accessed " + m.accessDate]) {
        if (!value) continue;
        const description = doc.createXULElement("description");
        description.textContent = value;
        description.style.overflowWrap = "anywhere";
        row.appendChild(description);
      }

      const detail = doc.createXULElement("description");
      detail.style.color = "var(--fill-secondary, currentColor)";
      detail.style.fontSize = "0.9em";
      const sizeKB = m.size ? (m.size / 1024).toFixed(1) + " KB" : "unknown size";
      const annText =
        m.annotationCount > 0 ? `, ${m.annotationCount} annotation(s)` : "";
      const tagText = m.tagCount > 0 ? `, tags: ${m.tags.join(", ")}` : "";
      const noteText = m.hasNote ? ", has note" : "";
      detail.textContent =
        `${m.contentType || "unknown type"} · ${sizeKB} · ` +
        `added ${new Date(m.dateAdded).toLocaleString()}` +
        annText +
        tagText +
        noteText;
      row.appendChild(detail);

      if (m.path) {
        const pathDesc = doc.createXULElement("description");
        pathDesc.style.color = "var(--fill-secondary, currentColor)";
        pathDesc.style.overflowWrap = "anywhere";
        pathDesc.style.fontSize = "0.8em";
        const storage = m.stored ? "Stored file" : m.linked ? "Linked file" : "Unknown storage mode";
        pathDesc.textContent = storage + ": " + m.path;
        row.appendChild(pathDesc);
      }

      list.appendChild(row);
    }
  },

  _collectKeepIDs() {
    const keep = [];
    for (const m of this.params.members) {
      const cb = document.getElementById("keep-" + m.id);
      if (!cb || typeof cb.checked !== "boolean") return [];
      if (cb.checked) keep.push(m.id);
    }
    return keep;
  },

  onAccept() {
    this.params.result = null;
    const keepIDs = this._collectKeepIDs();
    if (keepIDs.length === 0) {
      Services.prompt.alert(
        window,
        "Attaclone Dedup",
        "You must keep at least one attachment. Use 'Skip this item' to make no changes."
      );
      return false; // block dialog close
    }
    const deleteIDs = this.params.members
      .map((m) => m.id)
      .filter((id) => !keepIDs.includes(id));

    const merge = document.getElementById("dup-merge-annotations").checked;
    if (!merge && this.params.members.some(m => deleteIDs.includes(m.id) && m.annotationCount)) {
      Services.prompt.alert(window, "Attaclone Dedup",
        "Keep annotated copies or move their annotations to a single keeper.");
      return false;
    }
    if (merge && keepIDs.length !== 1) {
      Services.prompt.alert(window, "Attaclone Dedup", "Keep exactly one attachment to transfer annotations.");
      return false;
    }

    this.params.result = {
      skip: false,
      keepIDs,
      deleteIDs,
      mergeAnnotations: merge,
    };
    return true;
  },

  onCancel() {
    this.params.result = { skip: true };
    return true;
  },
};
