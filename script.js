const STORAGE_REMINDERS = "mymeds_reminders_v2_blue";
    const STORAGE_MISSED = "mymeds_missed_v2_blue";

    function loadJson(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return fallback;
        const data = JSON.parse(raw);
        return Array.isArray(data) || typeof data === "object" ? data : fallback;
      } catch {
        return fallback;
      }
    }

    function saveJson(key, value) {
      localStorage.setItem(key, JSON.stringify(value));
    }

    let reminders = loadJson(STORAGE_REMINDERS, []);
    let missedDoses = loadJson(STORAGE_MISSED, []);
    let editingId = null;
    let activeAlarmId = null;

    const form = document.getElementById("reminderForm");
    const nameInput = document.getElementById("medicineName");
    const purposeInput = document.getElementById("purpose");
    const dosageInput = document.getElementById("dosage");
    const timeInput = document.getElementById("time");
    const frequencySelect = document.getElementById("frequency");
    const startDateInput = document.getElementById("startDate");
    const endDateInput = document.getElementById("endDate");
    const onceDateInput = document.getElementById("onceDate");

    const customDaysContainer = document.getElementById("customDaysContainer");
    const customDaysRow = document.getElementById("customDaysRow");
    const onceDateContainer = document.getElementById("onceDateContainer");

    const todayList = document.getElementById("todayList");
    const todayCountChip = document.getElementById("todayCountChip");
    const medicinesList = document.getElementById("medicinesList");
    const missedList = document.getElementById("missedList");
    const totalSummary = document.getElementById("totalSummary");
    const submitBtn = document.getElementById("submitBtn");
    const cancelEditBtn = document.getElementById("cancelEditBtn");
    const editHint = document.getElementById("editHint");

    const currentDateEl = document.getElementById("currentDate");
    const currentTimeEl = document.getElementById("currentTime");

    const tabs = document.querySelectorAll(".tab-btn");
    const tabSections = document.querySelectorAll(".tab-section");
    const previewAlarmBtn = document.getElementById("previewAlarmBtn");
    const clearAllBtn = document.getElementById("clearAllBtn");

    const alarmModalBackdrop = document.getElementById("alarmModalBackdrop");
    const closeModalBtn = document.getElementById("closeModalBtn");
    const takeBtn = document.getElementById("takeBtn");
    const snoozeBtn = document.getElementById("snoozeBtn");
    const cancelDoseBtn = document.getElementById("cancelDoseBtn");
    const modalTextMain = document.getElementById("modalTextMain");
    const modalTime = document.getElementById("modalTime");

    let alarmAudioCtx = null;
    let alarmOsc = null;
    let alarmGain = null;
    let alarmBeepInterval = null;

    function startAlarmSound() {
      try {
        if (!window.AudioContext && !window.webkitAudioContext) return;
        if (!alarmAudioCtx) {
          const Ctx = window.AudioContext || window.webkitAudioContext;
          alarmAudioCtx = new Ctx();
        }
        if (alarmOsc) {
          stopAlarmSound();
        }
        alarmOsc = alarmAudioCtx.createOscillator();
        alarmGain = alarmAudioCtx.createGain();
        alarmOsc.type = "sine";
        alarmOsc.connect(alarmGain);
        alarmGain.connect(alarmAudioCtx.destination);

        let high = true;
        alarmGain.gain.setValueAtTime(0.0, alarmAudioCtx.currentTime);
        alarmOsc.start();

        if (alarmBeepInterval) clearInterval(alarmBeepInterval);
        alarmBeepInterval = setInterval(() => {
          if (!alarmAudioCtx) return;
          const now = alarmAudioCtx.currentTime;
          const freq = high ? 1200 : 800;
          high = !high;
          alarmOsc.frequency.setValueAtTime(freq, now);
          alarmGain.gain.cancelScheduledValues(now);
          alarmGain.gain.setValueAtTime(0.0, now);
          alarmGain.gain.linearRampToValueAtTime(0.35, now + 0.05);
          alarmGain.gain.linearRampToValueAtTime(0.0, now + 0.4);
        }, 500);
      } catch (e) {
        console.error("Alarm sound error", e);
      }
    }

    function stopAlarmSound() {
      try {
        if (alarmBeepInterval) {
          clearInterval(alarmBeepInterval);
          alarmBeepInterval = null;
        }
        if (alarmGain && alarmAudioCtx) {
          alarmGain.gain.cancelScheduledValues(alarmAudioCtx.currentTime);
          alarmGain.gain.setValueAtTime(0.0, alarmAudioCtx.currentTime);
        }
        if (alarmOsc) {
          alarmOsc.stop();
          alarmOsc.disconnect();
          alarmOsc = null;
        }
      } catch (e) {
        console.error("Stop alarm sound error", e);
      }
    }

    function updateClock() {
      const now = new Date();
      const dateOptions = { weekday: "short", year: "numeric", month: "short", day: "numeric" };
      currentDateEl.textContent = now.toLocaleDateString(undefined, dateOptions);
      currentTimeEl.textContent = now.toLocaleTimeString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit"
      });
    }
    updateClock();
    setInterval(updateClock, 1000);

    function formatTime24To12(timeStr) {
      if (!timeStr) return "";
      const [h, m] = timeStr.split(":").map(Number);
      const ampm = h >= 12 ? "PM" : "AM";
      const hour12 = h % 12 || 12;
      return hour12 + ":" + (m < 10 ? "0" + m : m) + " " + ampm;
    }

    function todayString(date = new Date()) {
      return date.toISOString().slice(0, 10);
    }

    function compareDates(a, b) {
      if (!a || !b) return 0;
      if (a < b) return -1;
      if (a > b) return 1;
      return 0;
    }

    function withinDateRange(reminder, date) {
      const dateStr = todayString(date);
      if (reminder.startDate && compareDates(dateStr, reminder.startDate) < 0) return false;
      if (reminder.endDate && compareDates(dateStr, reminder.endDate) > 0) return false;
      return true;
    }

    function shouldTriggerOnDate(reminder, date) {
      const day = date.getDay();
      const dateStr = todayString(date);
      if (!withinDateRange(reminder, date)) return false;

      switch (reminder.frequency) {
        case "daily":
          return true;
        case "weekdays":
          return day !== 0 && day !== 6;
        case "custom":
          return Array.isArray(reminder.daysOfWeek) && reminder.daysOfWeek.includes(day);
        case "monthly":
          return reminder.dayOfMonth === date.getDate();
        case "once":
          return reminder.dateOnce === dateStr;
        default:
          return false;
      }
    }

    function getStatus(reminder, now, target) {
      const diffMs = target.getTime() - now.getTime();
      const diffMinutes = diffMs / (1000 * 60);

      if (diffMinutes < -10) {
        return { label: "Passed", className: "status-pill" };
      } else if (Math.abs(diffMinutes) <= 1) {
        return { label: "Due now", className: "status-pill status-due" };
      } else if (diffMinutes <= 20) {
        return { label: "Soon", className: "status-pill status-soon" };
      } else {
        return { label: "Scheduled", className: "status-pill" };
      }
    }

    (function initCustomDayChips() {
      const labels = ["S", "M", "T", "W", "T", "F", "S"];
      for (let d = 0; d < 7; d++) {
        const chip = document.createElement("div");
        chip.className = "day-chip";
        chip.dataset.day = d;
        chip.textContent = labels[d];
        chip.addEventListener("click", () => {
          chip.classList.toggle("selected");
        });
        customDaysRow.appendChild(chip);
      }
    })();

    function getSelectedCustomDays() {
      const selected = [];
      customDaysRow.querySelectorAll(".day-chip.selected").forEach(chip => {
        selected.push(Number(chip.dataset.day));
      });
      return selected;
    }

    function setSelectedCustomDays(days) {
      customDaysRow.querySelectorAll(".day-chip").forEach(chip => {
        const d = Number(chip.dataset.day);
        chip.classList.toggle("selected", Array.isArray(days) && days.includes(d));
      });
    }

    function handleFrequencyChange() {
      const value = frequencySelect.value;
      customDaysContainer.style.display = value === "custom" ? "flex" : "none";
      onceDateContainer.style.display = value === "once" ? "flex" : "none";
    }
    frequencySelect.addEventListener("change", handleFrequencyChange);

    function validateDates(frequency, onceDate, startDate, endDate) {
      const today = todayString();
      if (onceDate && compareDates(onceDate, today) < 0) {
        alert("One‑time date cannot be in the past.");
        return false;
      }
      if (startDate && compareDates(startDate, today) < 0) {
        alert("Start date cannot be in the past.");
        return false;
      }
      if (startDate && endDate && compareDates(endDate, startDate) < 0) {
        alert("End date cannot be before start date.");
        return false;
      }
      if (frequency === "once" && !onceDate) {
        alert("Please select a date for the one‑time reminder.");
        return false;
      }
      return true;
    }

    function renderAll() {
      renderToday();
      renderMedicines();
      renderMissed();
      updateSummary();
    }

    function renderToday() {
      todayList.innerHTML = "";
      const now = new Date();
      const todayReminders = reminders.filter(r => shouldTriggerOnDate(r, now));

      if (!todayReminders.length) {
        todayList.innerHTML = `
          <div class="empty-state">
            <span>No reminders for today.</span>
          </div>
        `;
        todayCountChip.textContent = "0 active";
        return;
      }

      todayReminders.sort((a, b) => a.time.localeCompare(b.time));
      todayReminders.forEach(r => {
        const card = document.createElement("div");
        card.className = "reminder-card";

        const main = document.createElement("div");
        main.className = "card-main";

        const title = document.createElement("div");
        title.className = "card-title";
        title.textContent = r.name;

        const meta = document.createElement("div");
        meta.className = "card-sub";

        const freqText = (() => {
          switch (r.frequency) {
            case "daily": return "Every day";
            case "weekdays": return "Weekdays";
            case "custom": return "Custom days";
            case "monthly": return `Monthly (day ${r.dayOfMonth})`;
            case "once": return `One time (${r.dateOnce})`;
            default: return "";
          }
        })();

        meta.innerHTML = `
          <span><span class="badge-time">${formatTime24To12(r.time)}</span></span>
          ${r.dosage ? `<span class="badge-dosage">${r.dosage}</span>` : ""}
          ${r.purpose ? `<span class="badge-purpose">${r.purpose}</span>` : ""}
          <span class="badge-frequency">${freqText}</span>
        `;

        const next = document.createElement("div");
        next.className = "next-dose";
        next.textContent = "Planned at " + formatTime24To12(r.time);

        main.appendChild(title);
        main.appendChild(meta);
        main.appendChild(next);

        const actions = document.createElement("div");
        actions.className = "card-actions";

        const nowCopy = new Date();
        const target = new Date(nowCopy);
        const [h, m] = r.time.split(":").map(Number);
        target.setHours(h, m, 0, 0);

        const statusInfo = getStatus(r, nowCopy, target);
        const statusPill = document.createElement("div");
        statusPill.className = statusInfo.className + " status-pill";
        statusPill.textContent = statusInfo.label;

        const quickEdit = document.createElement("button");
        quickEdit.className = "btn-small btn-soft btn-with-icon";
        quickEdit.innerHTML = `<span class="btn-icon btn-icon-edit"></span>Edit`;
        quickEdit.addEventListener("click", () => startEditing(r.id));

        actions.appendChild(statusPill);
        actions.appendChild(quickEdit);

        card.appendChild(main);
        card.appendChild(actions);

        todayList.appendChild(card);
      });

      todayCountChip.textContent = todayReminders.length + " today";
    }

    function renderMedicines() {
      medicinesList.innerHTML = "";
      if (!reminders.length) {
        medicinesList.innerHTML = `
          <div class="empty-state">
            <span>No medicines saved.</span>
          </div>
        `;
        return;
      }

      reminders
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .forEach(r => {
          const card = document.createElement("div");
          card.className = "medicine-card";

          const main = document.createElement("div");
          main.className = "card-main";

          const title = document.createElement("div");
          title.className = "card-title";
          title.textContent = r.name;

          const meta = document.createElement("div");
          meta.className = "card-sub";

          const freqText = (() => {
            switch (r.frequency) {
              case "daily": return "Every day";
              case "weekdays": return "Weekdays only";
              case "custom": return "Custom weekly days";
              case "monthly": return "Monthly (same day)";
              case "once": return "One‑time";
              default: return "";
            }
          })();

          const dateSpan = (() => {
            const parts = [];
            if (r.startDate) parts.push("from " + r.startDate);
            if (r.endDate) parts.push("until " + r.endDate);
            if (!r.startDate && !r.endDate) return "";
            return parts.join(" ");
          })();

          meta.innerHTML = `
            <span><span class="badge-time">${formatTime24To12(r.time)}</span></span>
            ${r.dosage ? `<span class="badge-dosage">${r.dosage}</span>` : ""}
            ${r.purpose ? `<span class="badge-purpose">${r.purpose}</span>` : ""}
            <span class="badge-frequency">${freqText}</span>
            ${dateSpan ? `<span class="badge-date">${dateSpan}</span>` : ""}
          `;

          main.appendChild(title);
          main.appendChild(meta);

          const actions = document.createElement("div");
          actions.className = "card-actions";

          const editBtn = document.createElement("button");
          editBtn.className = "btn-small btn-soft btn-with-icon";
          editBtn.innerHTML = `<span class="btn-icon btn-icon-edit"></span>Edit`;
          editBtn.addEventListener("click", () => startEditing(r.id));

          const delBtn = document.createElement("button");
          delBtn.className = "btn-small btn-danger btn-with-icon";
          delBtn.innerHTML = `<span class="btn-icon btn-icon-delete"></span>Delete`;
          delBtn.addEventListener("click", () => {
            if (confirm("Delete this medicine and all its reminders?")) {
              reminders = reminders.filter(x => x.id !== r.id);
              saveJson(STORAGE_REMINDERS, reminders);
              renderAll();
            }
          });

          actions.appendChild(editBtn);
          actions.appendChild(delBtn);

          card.appendChild(main);
          card.appendChild(actions);

          medicinesList.appendChild(card);
        });
    }

    function renderMissed() {
      missedList.innerHTML = "";
      if (!missedDoses.length) {
        missedList.innerHTML = `
          <div class="empty-state">
            <span>No missed dosages.</span>
          </div>
        `;
        return;
      }

      missedDoses
        .slice()
        .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
        .forEach(m => {
          const card = document.createElement("div");
          card.className = "missed-card";

          const main = document.createElement("div");
          main.className = "card-main";

          const title = document.createElement("div");
          title.className = "card-title";
          title.textContent = m.name;

          const meta = document.createElement("div");
          meta.className = "card-sub";

          const timeStr = new Date(m.timestamp).toLocaleString(undefined, {
            weekday: "short",
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit"
          });

          meta.innerHTML = `
            <span class="badge-missed-reason">${m.reason || "Missed"}</span>
            <span>${timeStr}</span>
            ${m.dosage ? `<span class="badge-dosage">${m.dosage}</span>` : ""}
            ${m.purpose ? `<span class="badge-purpose">${m.purpose}</span>` : ""}
          `;

          main.appendChild(title);
          main.appendChild(meta);

          const actions = document.createElement("div");
          actions.className = "card-actions";

          const restoreBtn = document.createElement("button");
          restoreBtn.className = "btn-small btn-outline btn-with-icon";
          restoreBtn.innerHTML = `<span class="btn-icon btn-icon-restore"></span>Re‑schedule`;
          restoreBtn.addEventListener("click", () => {
            nameInput.value = m.name;
            purposeInput.value = m.purpose || "";
            dosageInput.value = m.dosage || "";
            frequencySelect.value = "once";
            handleFrequencyChange();
            onceDateInput.value = todayString();
            setEditing(null);
            window.scrollTo({ top: 0, behavior: "smooth" });
          });

          actions.appendChild(restoreBtn);
          card.appendChild(main);
          card.appendChild(actions);

          missedList.appendChild(card);
        });
    }

    function updateSummary() {
      const countMeds = reminders.length;
      const countMissed = missedDoses.length;
      totalSummary.textContent =
        (countMeds ? countMeds + " medicines · " : "No medicines · ") +
        (countMissed ? countMissed + " missed dose(s)" : "0 missed dose");
    }

    function setEditing(id) {
      editingId = id;
      if (id == null) {
        submitBtn.innerHTML = `<span class="btn-icon btn-icon-add"></span>Add medicine reminder`;
        cancelEditBtn.style.display = "none";
        editHint.textContent = "Add or edit medicines in this section.";
        form.reset();
        handleFrequencyChange();
        setSelectedCustomDays([]);
        onceDateInput.value = "";
        return;
      }

      const r = reminders.find(x => x.id === id);
      if (!r) return;

      nameInput.value = r.name;
      purposeInput.value = r.purpose || "";
      dosageInput.value = r.dosage || "";
      timeInput.value = r.time || "";
      frequencySelect.value = r.frequency || "daily";
      startDateInput.value = r.startDate || "";
      endDateInput.value = r.endDate || "";
      onceDateInput.value = r.dateOnce || "";
      setSelectedCustomDays(r.daysOfWeek || []);
      handleFrequencyChange();

      submitBtn.innerHTML = `<span class="btn-icon btn-icon-edit"></span>Update medicine reminder`;
      cancelEditBtn.style.display = "inline-flex";
      editHint.textContent = "Editing medicine (all sections stay updated).";
    }

    function startEditing(id) {
      setEditing(id);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    cancelEditBtn.addEventListener("click", () => setEditing(null));

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = nameInput.value.trim();
      const purpose = purposeInput.value.trim();
      const dosage = dosageInput.value.trim();
      const time = timeInput.value;
      const frequency = frequencySelect.value;
      const startDate = startDateInput.value || null;
      const endDate = endDateInput.value || null;
      const onceDate = onceDateInput.value || null;

      if (!name || !time) {
        alert("Please enter at least the medicine name and time.");
        return;
      }

      let daysOfWeek = null;
      let dayOfMonth = null;
      let dateOnce = null;

      if (frequency === "custom") {
        daysOfWeek = getSelectedCustomDays();
        if (!daysOfWeek.length) {
          alert("Please choose at least one custom day for weekly schedule.");
          return;
        }
      } else if (frequency === "monthly") {
        const d = startDate || todayString();
        dayOfMonth = Number(d.slice(8, 10));
      } else if (frequency === "once") {
        dateOnce = onceDate;
      }

      if (!validateDates(frequency, dateOnce, startDate, endDate)) {
        return;
      }

      const baseData = {
        name,
        purpose,
        dosage,
        time,
        frequency,
        daysOfWeek,
        dayOfMonth,
        dateOnce,
        startDate,
        endDate
      };

      if (editingId != null) {
        const idx = reminders.findIndex(x => x.id === editingId);
        if (idx !== -1) {
          reminders[idx] = {
            ...reminders[idx],
            ...baseData
          };
        }
      } else {
        reminders.push({
          id: Date.now(),
          ...baseData,
          createdDate: todayString(),
          lastTriggeredDate: null,
          manualNextTime: null
        });
      }

      saveJson(STORAGE_REMINDERS, reminders);
      setEditing(null);
      renderAll();
    });

    tabs.forEach(btn => {
      btn.addEventListener("click", () => {
        tabs.forEach(t => t.classList.remove("active"));
        btn.classList.add("active");
        const id = btn.dataset.tab;
        tabSections.forEach(sec => {
          sec.classList.toggle("active", sec.id === id);
        });
      });
    });

    function requestNotificationPermission() {
      if (!("Notification" in window)) return;
      if (Notification.permission === "default") {
        Notification.requestPermission();
      }
    }
    requestNotificationPermission();

    function openAlarmModal(reminder) {
      activeAlarmId = reminder.id;
      modalTextMain.innerHTML =
        `<strong>${reminder.name}</strong>` +
        (reminder.dosage ? " – " + reminder.dosage : "") +
        (reminder.purpose ? " (" + reminder.purpose + ")" : "");
      modalTime.textContent = "Scheduled at " + formatTime24To12(reminder.time);
      alarmModalBackdrop.classList.add("active");
      startAlarmSound();
    }

    function closeAlarmModal() {
      alarmModalBackdrop.classList.remove("active");
      activeAlarmId = null;
      stopAlarmSound();
    }

    closeModalBtn.addEventListener("click", closeAlarmModal);
    alarmModalBackdrop.addEventListener("click", (e) => {
      if (e.target === alarmModalBackdrop) closeAlarmModal();
    });

    previewAlarmBtn.addEventListener("click", () => {
      openAlarmModal({
        id: null,
        name: "Sample medicine",
        dosage: "1 tablet",
        purpose: "Preview only",
        time: "10:00"
      });
    });

    function logMissed(reminder, reason) {
      missedDoses.push({
        id: Date.now(),
        reminderId: reminder.id,
        name: reminder.name,
        dosage: reminder.dosage,
        purpose: reminder.purpose,
        timestamp: new Date().toISOString(),
        reason
      });
      saveJson(STORAGE_MISSED, missedDoses);
    }

    takeBtn.addEventListener("click", () => {
      if (activeAlarmId != null) {
        const r = reminders.find(x => x.id === activeAlarmId);
        if (r) {
          r.lastTriggeredDate = todayString();
          r.manualNextTime = null;
          saveJson(STORAGE_REMINDERS, reminders);
        }
      }
      closeAlarmModal();
      renderAll();
    });

    snoozeBtn.addEventListener("click", () => {
      if (activeAlarmId != null) {
        const r = reminders.find(x => x.id === activeAlarmId);
        if (r) {
          const now = new Date();
          const snoozeTime = new Date(now.getTime() + 5 * 60 * 1000);
          r.manualNextTime = snoozeTime.toISOString();
          r.lastTriggeredDate = null;
          saveJson(STORAGE_REMINDERS, reminders);
        }
      }
      closeAlarmModal();
      renderAll();
    });

    cancelDoseBtn.addEventListener("click", () => {
      if (activeAlarmId != null) {
        const r = reminders.find(x => x.id === activeAlarmId);
        if (r) {
          logMissed(r, "Cancelled");
          r.lastTriggeredDate = todayString();
          r.manualNextTime = null;
          saveJson(STORAGE_REMINDERS, reminders);
        }
      }
      closeAlarmModal();
      renderAll();
    });

    clearAllBtn.addEventListener("click", () => {
      if (!reminders.length) return;
      if (confirm("Clear all medicines and reminders?")) {
        reminders = [];
        saveJson(STORAGE_REMINDERS, reminders);
        renderAll();
      }
    });

    function showReminderAlert(reminder) {
      const message =
        `Time to take: ${reminder.name}` +
        (reminder.dosage ? " (" + reminder.dosage + ")" : "") +
        ` at ${formatTime24To12(reminder.time)}.`;

      openAlarmModal(reminder);

      if ("Notification" in window && Notification.permission === "granted") {
        new Notification("MyMeds – Medicine Reminder", { body: message });
      }
    }

    function checkRemindersLoop() {
      const now = new Date();
      const todayStr = todayString(now);

      reminders.forEach((r) => {
        if (!shouldTriggerOnDate(r, now)) return;

        let target;
        if (r.manualNextTime) {
          target = new Date(r.manualNextTime);
        } else {
          const [h, m] = r.time.split(":").map(Number);
          target = new Date(now);
          target.setHours(h, m, 0, 0);
        }

        const diffMs = target.getTime() - now.getTime();
        const diffMinutes = diffMs / (1000 * 60);

        if (Math.abs(diffMinutes) <= 0.5) {
          if (r.lastTriggeredDate !== todayStr) {
            r.lastTriggeredDate = todayStr;
            r.manualNextTime = null;
            showReminderAlert(r);
          }
        }
      });

      saveJson(STORAGE_REMINDERS, reminders);
      renderAll();
    }

    setInterval(checkRemindersLoop, 20000);

    handleFrequencyChange();
    renderAll();