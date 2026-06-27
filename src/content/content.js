/**
 * @license
 * Copyright (c) 2026 Arthur Adriansens
 * All rights reserved.
 *
 * This code is proprietary. You may not copy, modify,
 * distribute, or reverse-engineer this software without permission.
 *
 * Unauthorized use is strictly prohibited.
 */

/* 0. PREFERENCES */

const defaultPreferences = {
    altMode: "toggle",
    autoLogin: true,
    ignoreCtrl: true,
    language: "en",
};

async function getPreferences() {
    if (!chrome?.storage?.local) return;

    try {
        const result = await chrome.storage.local.get(["shortcutSettings"]);
        if (!result?.shortcutSettings) return;

        preferences = result.shortcutSettings;
    } catch (err) {
        console.log("Failed to load preferences from storage:", err);
    }

    fetchedPreferences = true;

    chrome.storage.onChanged.addListener((changes) => {
        const newPreferences = changes?.shortcutSettings?.newValue;
        if (newPreferences?.autoLogin === undefined) return;

        preferences = newPreferences;

        if (preferences.autoLogin) login();
        if (preferences.altMode == "hold") toggleShowShortcuts(undefined, false);
    });
}

let preferences = defaultPreferences;
let fetchedPreferences = false;
getPreferences();

let ctrlDown = false;

/* 1. UI SHORTCUTS */

let showShortcuts = false;
const shortcutButtons = [];
const buttonsWithShortcuts = [];
let coursesBtnWrapper, coursesBtn, notificationsBtnWrapper, notificationsBtn;

function getElements() {
    coursesBtnWrapper = document.querySelector("d2l-labs-navigation-main-header .d2l-navigation-s-course-menu");
    coursesBtn = coursesBtnWrapper?.children?.[0]?.shadowRoot?.querySelector("button");

    if (!coursesBtn) return false;
    buttonsWithShortcuts.push(coursesBtnWrapper);

    notificationsBtnWrapper = document.querySelector("d2l-labs-navigation-main-header .d2l-navigation-s-notification:last-child");
    notificationsBtn = notificationsBtnWrapper?.children?.[0]?.shadowRoot?.querySelector("button");

    if (!notificationsBtn) return false;
    buttonsWithShortcuts.push(notificationsBtn);

    createShortcutButtons();

    coursesBtn.addEventListener("click", createCourseShortcutButtons, { once: true });
    coursesBtnWrapper.children[0];

    return true;
}

const shortcutConfigDefaults = {
    c: { action: "Open course menu / show course shortcuts", group: "uiShortcuts" },
    u: { action: "Open notifications", group: "uiShortcuts" },
    Alt: { action: "Show shortcut badges", group: "uiShortcuts" },

    Space: { action: "Play / pause", group: "videoShortcuts" },
    ArrowRight: { action: "Skip forward 5s", group: "videoShortcuts" },
    ArrowLeft: { action: "Skip back 5s", group: "videoShortcuts" },
    ArrowUp: { action: "Volume up", group: "videoShortcuts" },
    ArrowDown: { action: "Volume down", group: "videoShortcuts" },
    f: { action: "Toggle fullscreen", group: "videoShortcuts" },
    m: { action: "Mute / unmute", group: "videoShortcuts" },
};

let courseShortcuts = {}; // Maps shortcut key to their courseId or link
let toastTimer;
let toastHover = false;

async function saveShortcutsToStorage() {
    if (!chrome?.storage?.local) return;

    try {
        await chrome.storage.local.set({ shortcutConfig: shortcutConfigDefaults, courseShortcuts });
    } catch (err) {
        console.warn("Failed to save shortcuts to storage:", err);
    }
}

async function changeShortcut(e) {
    e.preventDefault();
    e.stopPropagation();

    if (e?.target?.dataset?.courseId !== undefined) {
        showCourseShortcutPopup(e.target.dataset.courseId, e.target.textContent);
    }
}

function createShortcutButtons() {
    createShortcutButton("c", coursesBtnWrapper);
    createShortcutButton("u", notificationsBtnWrapper?.children?.[0], "margin-left: -6px;");
}

function createShortcutButton(letter, wrapper, styleExtra = "") {
    const btn = document.createElement("div");
    btn.classList.add("shortcutButton");
    btn.textContent = letter;

    if (styleExtra) btn.style.cssText += styleExtra;
    btn.onclick = changeShortcut;

    shortcutButtons.push(btn);
    wrapper.parentNode.insertBefore(btn, wrapper);
}

let buttonsAdded = false;
let courseButtonsRetries = 0;
const maxCourseButtonsRetries = 50; // 5 seconds

function createCourseShortcutButtons() {
    if (buttonsAdded) return;

    const courses = document.querySelectorAll(".d2l-courseselector-wrapper .d2l-datalist-item");

    // If courses are not loaded yet, retry after a short delay (up to max retries)
    if (courses.length === 0) {
        if (courseButtonsRetries < maxCourseButtonsRetries) {
            courseButtonsRetries++;
            setTimeout(createCourseShortcutButtons, 100);
        }
        return;
    }

    // Add shortcut buttons to each course item
    for (let course of courses) {
        const course_id = course.querySelector("[data-org-unit-id]")?.getAttribute("data-org-unit-id");
        if (course_id === undefined) continue;
        buttonsAdded = true;

        const btn = document.createElement("div");
        btn.classList.add("shortcutButton");
        btn.style.cssText += `position: relative; pointer-events: ${showShortcuts ? "auto" : "none"}; display: ${showShortcuts ? "flex" : "none"}; opacity: 1; margin-right: .5rem;`;

        // Search for key that redirects to the course (with courseId) (example: ufora.ugent.be/d2l/home/<courseId>) and place shortcut key in UI button
        let shortcutLetter;
        for (let key in courseShortcuts) {
            if (courseShortcuts[key].includes(course_id)) {
                shortcutLetter = key;
                break;
            }
        }

        btn.textContent = shortcutLetter || "+";
        btn.dataset.courseId = course_id;
        btn.onclick = changeShortcut;

        shortcutButtons.push(btn);
        const pinButton = course.querySelector("d2l-button-toggle");
        pinButton.parentNode.insertBefore(btn, pinButton);
    }
}

function toggleShowShortcuts(e, state = true) {
    if (e?.key === "Control") {
        ctrlDown = false;
        return;
    }

    if (e !== undefined) {
        if (e.key !== "Alt") return;
        e.preventDefault();
    }

    if (!buttonsAdded) createCourseShortcutButtons(); // happens with slow internet (courses menu opens before event listener of it opening is even added)

    if (preferences?.altMode === "hold") showShortcuts = state;

    shortcutButtons.forEach((btn) => {
        if (!btn) return;

        btn.style.pointerEvents = showShortcuts && btn.dataset.courseId !== undefined ? "auto" : "none";

        if (!btn.style.display) btn.style.opacity = showShortcuts ? "1" : "0";
        else btn.style.display = showShortcuts ? "flex" : "none";
    });
}

function uiShortcuts(e) {
    // Do not intercept keystrokes if the user is typing inside an input field or text area.
    const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : "";

    if (["input", "textarea"].includes(activeTag) || document.activeElement.isContentEditable) return;

    if (e.key !== "Control" && ctrlDown && preferences?.ignoreCtrl) return;

    switch (e.key) {
        case "Control":
            ctrlDown = true;
            break;

        case "Alt":
            if (preferences?.altMode === "toggle" || preferences?.altMode === undefined) {
                showShortcuts = !showShortcuts;
                break;
            } else {
                // "hold" Alt mode
                toggleShowShortcuts(e, true);
                break;
            }

        case "c":
            // simulate full interaction instead of just .click() (realistic event)
            if (!coursesBtn) return;
            createCourseShortcutButtons();

            coursesBtn.dispatchEvent(
                new MouseEvent("mouseup", {
                    bubbles: true,
                    cancelable: true,
                    composed: true,
                    view: window,
                }),
            );
            showShortcutToast('Shortcut "c" → Open course menu');
            break;

        case "u":
            if (!notificationsBtn) return;

            notificationsBtn.dispatchEvent(
                new MouseEvent("mouseup", {
                    bubbles: true,
                    cancelable: true,
                    composed: true,
                    view: window,
                }),
            );
            showShortcutToast('Shortcut "u" → Open notifications');
            break;

        default:
            const courseId = courseShortcuts[e.key];
            if (!courseId || mouseInVideoPlayer) break;

            if (courseId.includes(".")) {
                // courseId is a link
                showShortcutToast(`Shortcut "${e.key}" → Redirect to ${courseId}`);
                window.location.href = courseId;
                break;
            }

            showShortcutToast(`Shortcut "${e.key}" → Open course ${courseId}`);
            window.location.href = `/d2l/home/${courseId}`;
    }
}

/* 2. VIDEO SHORTCUTS */

// Adds keyboard shortcuts to d2l-labs-media-player

const skipInterval = 5; // seconds
let mouseInVideoPlayer = false;
let videoWrapper, video, muteButton;

function videoShortcuts(e) {
    // Do not intercept keystrokes if the user is typing inside an input field or text area.
    const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : "";

    if (["input", "textarea"].includes(activeTag) || document.activeElement.isContentEditable) return;
    if (!videoWrapper?.shadowRoot || !video) return;

    // Prevent page moving
    if (["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"].includes(e.key) && mouseInVideoPlayer) e.preventDefault();
    if (e.key == " ") e.preventDefault();

    if (e.key !== "Control" && ctrlDown && preferences?.ignoreCtrl) return;

    switch (e.key) {
        case "ArrowRight":
            video.currentTime += skipInterval;
            break;

        case "ArrowLeft":
            video.currentTime -= skipInterval;
            break;

        case "ArrowUp":
            video.volume = Math.min(1, video.volume + 0.1);
            break;

        case "ArrowDown":
            video.volume = Math.max(0, video.volume - 0.1);
            break;

        case " ":
            let promise;
            if (video.paused) {
                promise = video.play();
            } else {
                promise = video.pause();
            }

            promise?.catch((error) => {
                // Ignore AbortError when play is interrupted (happens when video is loading after seeking)
                if (error.name !== "AbortError") {
                    console.warn("Play error:", error);
                }
            });

            break;

        case "f":
            if (document.fullscreenElement?.nodeName === "D2L-LABS-MEDIA-PLAYER") {
                document.exitFullscreen();
                break;
            }

            videoWrapper.requestFullscreen();
            break;

        case "m":
            muteButton?.click();
            break;
    }
}

// Setup eventlisteners
function setupVideoShortcuts() {
    document.addEventListener("keydown", videoShortcuts);

    if (videoWrapper) {
        videoWrapper.addEventListener("mouseenter", mouseInVideo);
        videoWrapper.addEventListener("mouseleave", mouseOutPlayer);
    }

    console.log("Shortcuts loaded!");
}

/* 3. HELPER FUNCTIONS */

function mouseInVideo() {
    // Checks if the mouse is inside the player wrapper area
    mouseInVideoPlayer = true;
}

function mouseOutPlayer() {
    // Checks if the mouse leaves the player wrapper area
    mouseInVideoPlayer = false;
}

function getShortcutStatus(value) {
    const ch = String(value || "")
        .trim()
        .toLowerCase();

    if (ch.length !== 1 || /\s/.test(ch)) {
        return { valid: false, message: "Invalid shortcut" };
    }

    const conflict = courseShortcuts[ch] && !courseShortcuts[ch]?.includes(currentCourseSelected) ? [ch, courseShortcuts[ch]] : [];
    if (conflict.length > 0) return { valid: "warning", message: `"${ch}" is already in use, old shortcut will be replaced`, conflict: conflict };

    return {
        valid: true,
        message: courseShortcuts[ch] === currentCourseSelected ? `Same as current shortcut: "${ch}"` : `Available shortcut: "${ch}"`,
    };
}

function updateCourseShortcutButton(courseId, key) {
    shortcutButtons.forEach((btn) => {
        // courseId can be the id, or a link that contains the id ==> using includes: equal to id or includes id
        if (courseId.includes(btn?.dataset?.courseId)) {
            btn.textContent = key || "+";
        }
    });
}

const closePopup = () => {
    if (!editor) return;

    editor.overlay.style.display = "none";
    popupOpen = false;
};

const updateStatus = () => {
    if (!editor) return;

    const { valid, message } = getShortcutStatus(editor.input.value);
    editor.status.textContent = message;
    editor.status.style.color = valid == "warning" ? "#d38902" : (valid ? "#0b6f31" : "#b03535"); // prettier-ignore
    editor.saveBtn.disabled = !valid;
    editor.saveBtn.style.opacity = valid ? "1" : "0.55";
};

function waitForElement(selector, { root = document.body, timeout } = {}) {
    return new Promise((resolve, reject) => {
        // Check immediately (in case it's already there)
        const existing = root.querySelector(selector);
        if (existing) return resolve(existing);

        // Observe DOM changes
        const observer = new MutationObserver(() => {
            const el = root.querySelector(selector);
            if (el) {
                observer.disconnect();
                resolve(el);
            }
        });

        observer.observe(root, {
            childList: true,
            subtree: true,
        });

        // Optional timeout
        if (timeout) {
            setTimeout(() => {
                observer.disconnect();
                reject(new Error("Element not found within timeout"));
            }, timeout);
        }
    });
}

/* 4. AUTO LOGIN */

function login() {
    if (!window.location.href.startsWith("https://elosp.ugent.be/welcome")) return;

    const login_btn = document.getElementById("ugent-login-button");
    login_btn?.click();
}

/* 5. SHORTCUT POPUPS */

// New/edit shortcut popup (midden van scherm)

// als parameter course = true ==> title: "course shortcut" bovenaan (naast close button),
// input field met huidige shortcut (of leeg) ==> shortcut check text er (in klein) juist onder (groen: check, nog niet in gebruik, oranje: check, al in gebruik, rood: niet geldig)
// dropdown met alle mogelijke tabladen van een course => via fetch alle tabs ophalen van de course (programmeer ik zelf wel) ("Ufora/start", "Inhoud", "Agenda", "Cijfers", ...)
// cancel & save button

let popupOpen = false;
let editor, currentCourseSelected, oldShortcut;

function createShortcutEditorPopup() {
    const overlay = document.createElement("div");
    overlay.classList.add("shortcutEditorPopupOverlay");

    const box = document.createElement("div");
    box.classList.add("shortcutEditorPopup");

    box.innerHTML = `
        <div class="top">
            <h2 class="d2l-heading vui-heading-4">Course shortcut</h2>
            <button id="shortcutPopupClose" class="d2l-body-compact">✕</button>
        </div>
        <label for="shortcutPopupInput" class="d2l-body-compact">Shortcut</label>
        <input id="shortcutPopupInput" maxlength="1" class="d2l-body-compact" />
        <div id="shortcutPopupStatus" class="d2l-body-compact"></div>

        <label for="shortcutPopupLink" class="d2l-body-compact">Custom Link</label>
        <input id="shortcutPopupLink" type="text" class="d2l-body-compact" placeholder="default: course homepage" />
        <p class="d2l-body-compact"><i>This is optional: 
            <u id="shortcutPopupReadMore" style="cursor:pointer;">read more</u>
            <div id="more">
                Redirect to a different tab, instead of the default home tab of the course. 
                This can be any link: 
                <ul>
                    <li><u>https://ufora.ugent.be/d2l/home/...</u> is the default home tab of the course</li>
                    <li><u>https://ufora.ugent.be/d2l/le/content/.../Home</u> will redirect to the content of the course instead of the home tab</li>
                </ul>
                
                Just copy and paste any link here.
            </div>
        </i></p>

        <div class="controls">
            <button id="shortcutPopupDelete">Delete</button>
            <div>
                <button id="shortcutPopupCancel">Cancel</button>
                <button id="shortcutPopupSave">Save</button>
            </div>
        </div>
    `;

    overlay.appendChild(box);
    document.body.appendChild(overlay);

    const readMore = box.querySelector("#shortcutPopupReadMore");
    const more = box.querySelector("#more");
    readMore?.addEventListener("click", () => {
        const toggled = readMore.dataset.clicked;

        if (!toggled) readMore.dataset.clicked = "true";
        else delete readMore.dataset.clicked;

        readMore.textContent = toggled ? "read more" : "hide extra info";
        box.style.width = toggled ? "" : "min(400px, 90vw)";
        if (more) more.style.display = toggled ? "none" : "block";
    });

    editor = {
        overlay: overlay,
        input: box.querySelector("#shortcutPopupInput"),
        linkInput: box.querySelector("#shortcutPopupLink"),
        status: box.querySelector("#shortcutPopupStatus"),
        closeBtn: box.querySelector("#shortcutPopupClose"),
        cancelBtn: box.querySelector("#shortcutPopupCancel"),
        saveBtn: box.querySelector("#shortcutPopupSave"),
        deleteBtn: box.querySelector("#shortcutPopupDelete"),
    };

    editor.overlay.addEventListener("click", (event) => {
        if (event.target === editor.overlay) closePopup();
    });

    editor.closeBtn.addEventListener("click", closePopup);
    editor.cancelBtn.addEventListener("click", closePopup);
    editor.deleteBtn.addEventListener("click", async () => {
        delete courseShortcuts[oldShortcut];
        await saveShortcutsToStorage();
        updateCourseShortcutButton(currentCourseSelected);
        closePopup();
    });
    editor.saveBtn.addEventListener("click", async () => {
        const key = String(editor.input.value || "")
            .trim()
            .toLowerCase();

        const { valid, conflict } = getShortcutStatus(key);
        if (!valid) return;

        if (valid == "warning" && conflict?.length > 0) {
            // remove current shortcut to be replaced
            delete courseShortcuts[conflict[0]];
        }

        // Add shortcut with courseId or link
        if (editor.linkInput.value) delete courseShortcuts[key];

        // Remove old shortcut
        if (oldShortcut in courseShortcuts) delete courseShortcuts[oldShortcut]; // Remove old shortcut
        courseShortcuts[key] = editor.linkInput.value || currentCourseSelected;
        await saveShortcutsToStorage();

        updateCourseShortcutButton(editor.linkInput.value || currentCourseSelected, key);
        closePopup();
        showShortcutToast(`Saved shortcut "${key}"`);
    });

    editor.input.addEventListener("input", updateStatus);
    const autoSubmit = (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            editor.saveBtn.click();
        }
    };
    editor.input.addEventListener("keydown", autoSubmit);
    editor.linkInput.addEventListener("keydown", autoSubmit);
}

function showCourseShortcutPopup(courseId, shortcut) {
    popupOpen = true;
    currentCourseSelected = courseId;
    oldShortcut = shortcut;
    if (!editor) createShortcutEditorPopup();

    editor.overlay.style.display = "flex";

    editor.input.value = shortcut && shortcut !== "+" ? shortcut : "";
    editor.linkInput.value = "";

    if (shortcut !== "+") {
        editor.input.value = shortcut;

        if (courseId?.includes(".")) {
            editor.linkInput.value = courseId; // courseId is a link
        } else {
            const link = courseShortcuts[shortcut];
            if (link && link !== courseId) editor.linkInput.value = link;
        }
    }

    editor.input.focus();
    editor.input.select();
    updateStatus();
}

// Shortcut currently processing popup (links onder)

// als shortcut geactiveerd wordt, tonen wat shortcut is (parameter van functie) en wat het doet
// als letter typen, maar meerdere shortcuts beginnen met letter, zoals "c + a + ...", dan wachten tot volgende letter is getypt (of enter om gewoon "c" te doen)
// links onder tonen welke shortcut "in progress is" ==> 2de popup

function showShortcutToast(message, duration = 1700) {
    let toast = document.getElementById("ufora-shortcut-toast");

    if (!toast) {
        toast = document.createElement("div");
        toast.id = "ufora-shortcut-toast";
        toast.classList.add("shortcutToast");

        toast.addEventListener("mouseenter", () => {
            toastHover = true;
            clearTimeout(toastTimer);
        });
        toast.addEventListener("mouseleave", () => {
            toastHover = false;
            clearTimeout(toastTimer);
            toastTimer = setTimeout(() => {
                toast.style.opacity = "0";
                toast.style.pointerEvents = "none";
            }, 500);
        });
        document.body.appendChild(toast);
    }

    toast.textContent = message;
    toast.style.opacity = "1";
    toast.style.pointerEvents = "auto";

    clearTimeout(toastTimer); // stop old timer if user triggers another shortcut while one is already being shown
    if (!toastHover) {
        toastTimer = setTimeout(() => {
            toast.style.opacity = "0";
            toast.style.pointerEvents = "none";
        }, duration);
    }
}

/* 6. INITIALIZE ALL SHORTCUTS */

// 1. UI SHORTCUTS
let elementsExist = getElements(); // try fast way

async function initializeShortcuts() {
    try {
        const result = await chrome?.storage?.local?.get(["courseShortcuts"]);
        if (result?.courseShortcuts) {
            courseShortcuts = result.courseShortcuts;
        }
    } catch (err) {
        console.warn("Failed to load courseShortcuts from storage:", err);
        return false;
    }
    await saveShortcutsToStorage();
    return true;
}

document.addEventListener("keydown", uiShortcuts);
document.addEventListener("keyup", (e) => toggleShowShortcuts(e, false));
document.addEventListener("visibilitychange", (e) => {
    // TODO: alt+tab om te switchen zorgt voor problemen

    // Tab switches
    ctrlDown = false;
    if (preferences?.altMode === "hold") toggleShowShortcuts(undefined, false);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== "shortcut_edit") return;

    const { courseId, key } = message;
    if (!courseId) return;

    if (!editor) createShortcutEditorPopup();
    showCourseShortcutPopup(courseId, key || courseShortcuts[courseId] || "+");
    sendResponse({ success: true });
});

initializeShortcuts();

window.onload = async () => {
    if (!fetchedPreferences) await getPreferences(); // wait for it to be completed, if not completed yet for some reason
    if (preferences?.autoLogin) login();

    if (!elementsExist) {
        getElements(); // try again (in case the buttons weren't loaded on first try)
    }

    // 2. VIDEO SHORTCUTS

    let retries = 0;
    const maxRetries = 50; // Retry for up to 5 seconds (50 * 100ms)
    const searchVideoPlayer = () => {
        videoWrapper = document.querySelector("d2l-labs-media-player");

        // Try to access shadowRoot (possibly not loaded yet ==> retry)
        if (videoWrapper?.shadowRoot) {
            video = videoWrapper.shadowRoot.querySelector("video");
            muteButton = videoWrapper.shadowRoot.querySelector("#d2l-labs-media-player-volume-container > d2l-button-icon");
        }

        // If video element is found, set up shortcuts
        if (video && videoWrapper?.shadowRoot) {
            setupVideoShortcuts();
        } else if (retries < maxRetries) {
            // Retry after 100ms
            retries++;
            setTimeout(searchVideoPlayer, 100);
        } else {
            console.log("Failed to initialize video shortcuts: Could not find video player or shadow DOM");
        }
    };

    searchVideoPlayer();
};

// Auto login when popup appears

waitForElement(".d2l-dialog.d2l-dialog-mvc")
    .then((el) => {
        console.log("Dialog appeared");
        window.open("/d2l/login?target=%2fd2l%2flp%2fauth%2fsessionlogin%2fFinalizeLogin%3fisUsernamePasswordLogin%3d0&sessionExpired=1", "_blank");
    })
    .catch(console.log);

// waitForElement(".d2l-dialog.d2l-dialog-mvc")
//     .then((el) => {
//         console.log("Dialog appeared");
//         return el.querySelector("iframe") ? el : waitForElement("iframe", { root: el }).then(() => el);
//     })
//     .then((el) => {
//         if (preferences?.autoLogin !== undefined && !preferences.autoLogin) {
//             console.log("Auto login disabled");
//             return;
//         }

//         const iframe = el.querySelector("iframe");
//         if (!iframe) {
//             console.log("Iframe not found");
//             return;
//         }

//         console.log("Waiting for iframe to load...");

//         const handleIframe = () => {
//             let doc;

//             try {
//                 doc = iframe.contentDocument || iframe.contentWindow.document;
//             } catch (e) {
//                 console.log("Cannot access iframe (cross-origin)", e);
//                 return;
//             }

//             const start = () => {
//                 console.log("Iframe DOM ready");

//                 const tryFindLink = () => {
//                     const link = doc.querySelector(".d2l-link");
//                     console.log("Searching link:", !!link);
//                     if (link) {
//                         console.log("✅ Clicking login link");
//                         link.click();
//                         return true;
//                     }
//                     return false;
//                 };

//                 // Try immediately
//                 if (tryFindLink()) return;

//                 const observer = new MutationObserver(() => {
//                     if (tryFindLink()) {
//                         observer.disconnect();
//                     }
//                 });

//                 // Observe entire document (more reliable than body)
//                 observer.observe(doc.documentElement, {
//                     childList: true,
//                     subtree: true,
//                 });

//                 console.log("Observer attached to iframe DOM");
//             };

//             // Ensure body exists
//             if (!doc.body) {
//                 console.log("Waiting for iframe DOMContentLoaded...");
//                 doc.addEventListener("DOMContentLoaded", start, { once: true });
//             } else {
//                 start();
//             }
//         };

//         if (iframe.contentDocument?.readyState === "complete") {
//             handleIframe();
//         } else {
//             iframe.addEventListener("load", handleIframe, { once: true });
//         }
//     })
//     .catch(console.log);

// waitForElement(".d2l-dialog.d2l-dialog-mvc")
//     .then(() => {
//         if (preferences?.autoLogin !== undefined && !preferences.autoLogin) return;

//         setTimeout(() => {
//             const active = document.activeElement;
//             if (!active) return;

//             active.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
//             active.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
//         }, 1000);
//     })
//     .catch(console.log);
