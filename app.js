import { FilesetResolver, HandLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.15";

const webcam = document.getElementById("webcam");
const overlay = document.getElementById("overlay");
const ctx = overlay.getContext("2d");
const statusEl = document.getElementById("status");
const startButton = document.getElementById("startButton");
const stopButton = document.getElementById("stopButton");
const objectsLayer = document.getElementById("objectsLayer");
const addButton = document.getElementById("addButton");
const binZone = document.getElementById("binZone");

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17]
];

const OBJECT_TEMPLATES = [
  {
    className: "star-card",
    content: '<div class="icon">✦</div><div class="label">Nova Tile</div>',
    rotation: 0
  },
  {
    className: "note-card",
    content: '<div class="label">New Note</div><p>Move me around</p>',
    rotation: 0
  },
  {
    className: "orb",
    content: '<div class="glow"></div>',
    rotation: 0
  },
  {
    className: "rocket",
    content: "<span>🛰️</span>",
    rotation: 0
  },
  {
    className: "prism",
    content: '<div class="prism-inner"></div>',
    rotation: 45
  }
];

const ADD_BUTTON_HIT_PADDING = 44;
const BIN_HIT_PADDING = 64;
const SCALE_MIN = 0.55;
const SCALE_MAX = 2.5;

let handLandmarker;
let stream;
let rafId;
let lastVideoTime = -1;
let draggedElement = null;
let dragOffsetX = 0;
let dragOffsetY = 0;
let dragStartPinchDistance = 0;
let dragStartPinchAngle = 0;
let dragStartScale = 1;
let dragStartRotation = 0;
let activeDragHandKey = null;
let autoStartAttempted = false;
const handStateByKey = {};

function getDraggables() {
  return Array.from(document.querySelectorAll(".draggable"));
}

function setStatus(text) {
  statusEl.textContent = text;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function distance2D(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

function angle2D(a, b) {
  return Math.atan2(a.y - b.y, a.x - b.x);
}

function normalizeDegrees(deg) {
  let out = deg;
  while (out > 180) out -= 360;
  while (out < -180) out += 360;
  return out;
}

function getObjectScale(element) {
  return Number(element.dataset.scale ?? "1") || 1;
}

function getObjectRotation(element) {
  return Number(element.dataset.rotation ?? "0") || 0;
}

function applyObjectTransform(element) {
  element.style.setProperty("--obj-scale", String(getObjectScale(element)));
  element.style.setProperty("--obj-rotation", `${getObjectRotation(element)}deg`);
}

function ensureObjectTransform(element) {
  if (!element.dataset.scale) {
    element.dataset.scale = "1";
  }
  if (!element.dataset.rotation) {
    const defaultRotation = element.classList.contains("prism") ? 45 : 0;
    element.dataset.rotation = String(defaultRotation);
  }
  applyObjectTransform(element);
}

function initExistingObjects() {
  getDraggables().forEach((el) => ensureObjectTransform(el));
}

function getHandKey(handednessEntry, fallbackIndex) {
  const label = handednessEntry?.[0]?.categoryName;
  if (label === "Left" || label === "Right") {
    return label;
  }
  return `Hand${fallbackIndex}`;
}

function getHandState(handKey) {
  if (!handStateByKey[handKey]) {
    handStateByKey[handKey] = {
      isPinching: false,
      addTapLock: false
    };
  }
  return handStateByKey[handKey];
}

function resetHandStates() {
  Object.values(handStateByKey).forEach((state) => {
    state.isPinching = false;
    state.addTapLock = false;
  });
}

function drawHand(landmarks, pinchStrength) {
  const w = overlay.width;
  const h = overlay.height;

  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(52, 211, 153, 0.92)";
  HAND_CONNECTIONS.forEach(([i, j]) => {
    const a = landmarks[i];
    const b = landmarks[j];
    ctx.beginPath();
    ctx.moveTo((1 - a.x) * w, a.y * h);
    ctx.lineTo((1 - b.x) * w, b.y * h);
    ctx.stroke();
  });

  landmarks.forEach((lm, idx) => {
    const x = (1 - lm.x) * w;
    const y = lm.y * h;
    ctx.beginPath();
    ctx.fillStyle = idx === 8 ? "#22d3ee" : "#34d399";
    ctx.arc(x, y, idx === 8 ? 7 : 4, 0, Math.PI * 2);
    ctx.fill();
  });

  const indexTip = landmarks[8];
  const px = (1 - indexTip.x) * w;
  const py = indexTip.y * h;
  const pinchRadius = Math.max(9, 44 * pinchStrength);
  ctx.beginPath();
  ctx.strokeStyle = "rgba(34, 211, 238, 0.9)";
  ctx.lineWidth = 2;
  ctx.arc(px, py, pinchRadius, 0, Math.PI * 2);
  ctx.stroke();
}

function pointerFromLandmark(indexTip) {
  const rect = overlay.getBoundingClientRect();
  return {
    clientX: rect.left + (1 - indexTip.x) * rect.width,
    clientY: rect.top + indexTip.y * rect.height
  };
}

function clearHoverState() {
  getDraggables().forEach((item) => item.classList.remove("is-hovered"));
}

function clearGrabState() {
  getDraggables().forEach((item) => item.classList.remove("is-grabbed"));
}

function moveDraggedElement(pointer) {
  if (!draggedElement) return;

  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const elementRect = draggedElement.getBoundingClientRect();
  const halfW = elementRect.width / 2;
  const halfH = elementRect.height / 2;

  const x = clamp(pointer.clientX - dragOffsetX, halfW, viewportWidth - halfW);
  const y = clamp(pointer.clientY - dragOffsetY, halfH, viewportHeight - halfH);

  draggedElement.style.left = `${(x / viewportWidth) * 100}%`;
  draggedElement.style.top = `${(y / viewportHeight) * 100}%`;
}

function addRandomObject() {
  const template = OBJECT_TEMPLATES[Math.floor(Math.random() * OBJECT_TEMPLATES.length)];
  const el = document.createElement("div");
  el.className = `draggable ${template.className}`;
  el.innerHTML = template.content;
  el.dataset.scale = "1";
  el.dataset.rotation = String(template.rotation ?? 0);
  applyObjectTransform(el);

  const pad = 120;
  const minX = pad;
  const maxX = window.innerWidth - pad;
  const minY = 120;
  const maxY = window.innerHeight - 120;

  const x = clamp(window.innerWidth * 0.5 + (Math.random() - 0.5) * 260, minX, maxX);
  const y = clamp(window.innerHeight * 0.5 + (Math.random() - 0.5) * 220, minY, maxY);

  el.style.left = `${(x / window.innerWidth) * 100}%`;
  el.style.top = `${(y / window.innerHeight) * 100}%`;

  objectsLayer.appendChild(el);
}

function isPointerInside(pointer, element, padding = 0) {
  const rect = element.getBoundingClientRect();
  return (
    pointer.clientX >= rect.left - padding &&
    pointer.clientX <= rect.right + padding &&
    pointer.clientY >= rect.top - padding &&
    pointer.clientY <= rect.bottom + padding
  );
}

function getExpandedRect(element, padding) {
  const rect = element.getBoundingClientRect();
  return {
    left: rect.left - padding,
    top: rect.top - padding,
    right: rect.right + padding,
    bottom: rect.bottom + padding
  };
}

function isDraggedObjectInBin() {
  if (!draggedElement) return false;

  const objectRect = draggedElement.getBoundingClientRect();
  const binRect = getExpandedRect(binZone, BIN_HIT_PADDING);
  const objectCenterX = objectRect.left + objectRect.width / 2;
  const objectCenterY = objectRect.top + objectRect.height / 2;

  const centerInside =
    objectCenterX >= binRect.left &&
    objectCenterX <= binRect.right &&
    objectCenterY >= binRect.top &&
    objectCenterY <= binRect.bottom;

  const overlapW = Math.max(0, Math.min(objectRect.right, binRect.right) - Math.max(objectRect.left, binRect.left));
  const overlapH = Math.max(0, Math.min(objectRect.bottom, binRect.bottom) - Math.max(objectRect.top, binRect.top));
  const overlapRatio = (overlapW * overlapH) / Math.max(1, objectRect.width * objectRect.height);

  return centerInside || overlapRatio > 0.12;
}

function updateDraggedTransform(pinchDistance, pinchAngle) {
  if (!draggedElement || dragStartPinchDistance <= 0) return;

  const scaleRatio = pinchDistance / dragStartPinchDistance;
  const nextScale = clamp(dragStartScale * scaleRatio, SCALE_MIN, SCALE_MAX);

  const deltaDeg = normalizeDegrees(((pinchAngle - dragStartPinchAngle) * 180) / Math.PI);
  const nextRotation = dragStartRotation + deltaDeg;

  draggedElement.dataset.scale = String(nextScale);
  draggedElement.dataset.rotation = String(nextRotation);
  applyObjectTransform(draggedElement);
}

function startDraggingObject(element, pointer, pinchDistance, pinchAngle) {
  draggedElement = element;
  ensureObjectTransform(draggedElement);
  draggedElement.classList.add("is-grabbed");

  const rect = draggedElement.getBoundingClientRect();
  dragOffsetX = pointer.clientX - (rect.left + rect.width / 2);
  dragOffsetY = pointer.clientY - (rect.top + rect.height / 2);

  dragStartPinchDistance = Math.max(0.01, pinchDistance);
  dragStartPinchAngle = pinchAngle;
  dragStartScale = getObjectScale(draggedElement);
  dragStartRotation = getObjectRotation(draggedElement);

  if (objectsLayer.lastElementChild !== draggedElement) {
    objectsLayer.appendChild(draggedElement);
  }
}

function removeDraggedIfInBin() {
  if (!draggedElement) return false;
  if (!isDraggedObjectInBin()) return false;

  draggedElement.remove();
  draggedElement = null;
  binZone.classList.remove("is-hot");
  return true;
}

function releaseDraggedElement() {
  if (!draggedElement) {
    binZone.classList.remove("is-hot");
    dragStartPinchDistance = 0;
    activeDragHandKey = null;
    return;
  }

  const removed = removeDraggedIfInBin();
  if (!removed && draggedElement) {
    draggedElement.classList.remove("is-grabbed");
  }

  draggedElement = null;
  dragOffsetX = 0;
  dragOffsetY = 0;
  dragStartPinchDistance = 0;
  dragStartPinchAngle = 0;
  dragStartScale = 1;
  dragStartRotation = 0;
  activeDragHandKey = null;
  binZone.classList.remove("is-hot");
}

function handleAddTap(pointer, isCurrentlyPinching, handState) {
  const insideAdd = isPointerInside(pointer, addButton, ADD_BUTTON_HIT_PADDING);
  if (!insideAdd) {
    handState.addTapLock = false;
    return insideAdd;
  }

  if (!isCurrentlyPinching && !handState.addTapLock) {
    addRandomObject();
    handState.addTapLock = true;
  }

  return insideAdd;
}

function processHandInteraction(landmarks, handKey) {
  const handState = getHandState(handKey);
  const indexTip = landmarks[8];
  const thumbTip = landmarks[4];
  const pointer = pointerFromLandmark(indexTip);
  const pinchDistance = distance2D(indexTip, thumbTip);
  const pinchAngle = angle2D(indexTip, thumbTip);

  const pinchDownThreshold = 0.055;
  const pinchUpThreshold = 0.075;
  let pinchStarted = false;

  if (!handState.isPinching && pinchDistance < pinchDownThreshold) {
    handState.isPinching = true;
    pinchStarted = true;
    handState.addTapLock = true;
  } else if (handState.isPinching && pinchDistance > pinchUpThreshold) {
    handState.isPinching = false;
    if (activeDragHandKey === handKey) {
      releaseDraggedElement();
    }
    handState.addTapLock = false;
  }

  const addHovered = handleAddTap(pointer, handState.isPinching, handState);

  if (!draggedElement) {
    const hit = document.elementFromPoint(pointer.clientX, pointer.clientY);
    const hovered = hit?.closest?.(".draggable");
    if (hovered) {
      hovered.classList.add("is-hovered");
      if (handState.isPinching && pinchStarted) {
        activeDragHandKey = handKey;
        startDraggingObject(hovered, pointer, pinchDistance, pinchAngle);
      }
    }
  }

  if (handState.isPinching && draggedElement && activeDragHandKey === handKey) {
    moveDraggedElement(pointer);
    updateDraggedTransform(pinchDistance, pinchAngle);
    binZone.classList.toggle("is-hot", isDraggedObjectInBin());
  }

  const pinchStrength = Math.max(0, Math.min(1, (0.12 - pinchDistance) / 0.08));
  return {
    pinchStrength,
    addHovered,
    isPinching: handState.isPinching
  };
}

function resetInteractiveState() {
  clearHoverState();
  clearGrabState();
  addButton.classList.remove("is-hovered");
  binZone.classList.remove("is-hot");
  resetHandStates();
  activeDragHandKey = null;
  releaseDraggedElement();
}

function renderLoop() {
  if (!handLandmarker || webcam.readyState < 2) {
    rafId = requestAnimationFrame(renderLoop);
    return;
  }

  if (webcam.videoWidth > 0 && webcam.videoHeight > 0) {
    if (overlay.width !== webcam.videoWidth || overlay.height !== webcam.videoHeight) {
      overlay.width = webcam.videoWidth;
      overlay.height = webcam.videoHeight;
    }

    ctx.clearRect(0, 0, overlay.width, overlay.height);

    const nowInMs = performance.now();
    if (webcam.currentTime !== lastVideoTime) {
      lastVideoTime = webcam.currentTime;
      const result = handLandmarker.detectForVideo(webcam, nowInMs);

      if (result.landmarks.length > 0) {
        clearHoverState();

        let anyPinching = false;
        let addHoveredByAnyHand = false;
        const activeHandKeysThisFrame = new Set();

        result.landmarks.forEach((landmarks, index) => {
          const handKey = getHandKey(result.handedness?.[index], index);
          activeHandKeysThisFrame.add(handKey);

          const handFeedback = processHandInteraction(landmarks, handKey);
          drawHand(landmarks, handFeedback.pinchStrength);

          anyPinching = anyPinching || handFeedback.isPinching;
          addHoveredByAnyHand = addHoveredByAnyHand || handFeedback.addHovered;
        });

        addButton.classList.toggle("is-hovered", addHoveredByAnyHand);

        if (draggedElement && activeDragHandKey && !activeHandKeysThisFrame.has(activeDragHandKey)) {
          releaseDraggedElement();
        }

        setStatus(
          anyPinching
            ? "Pinch active: move, scale, and rotate."
            : "Track 1-2 hands. Tap + to add. Drag to bin to delete."
        );
      } else {
        setStatus("Show one or two hands to the camera.");
        resetInteractiveState();
      }
    }
  }

  rafId = requestAnimationFrame(renderLoop);
}

async function setupModel() {
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.15/wasm"
  );

  const modelAssetPath =
    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

  try {
    handLandmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath,
        delegate: "GPU"
      },
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5
    });
  } catch (gpuError) {
    console.warn("GPU delegate failed. Falling back to CPU delegate.", gpuError);
    handLandmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath,
        delegate: "CPU"
      },
      runningMode: "VIDEO",
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5
    });
  }

  setStatus("Model ready. Requesting camera permission...");
  if (!autoStartAttempted) {
    autoStartAttempted = true;
    await startCamera();
  }
}

async function startCamera() {
  if (stream) return;

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 1920 },
        height: { ideal: 1080 }
      },
      audio: false
    });

    webcam.srcObject = stream;
    await webcam.play();

    startButton.disabled = true;
    stopButton.disabled = false;
    setStatus("Camera started. Show one or two hands.");

    cancelAnimationFrame(rafId);
    renderLoop();
  } catch (error) {
    console.error(error);
    setStatus("Unable to access webcam. Please allow camera permissions.");
  }
}

function stopCamera() {
  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = undefined;
  }

  cancelAnimationFrame(rafId);
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  resetInteractiveState();

  startButton.disabled = false;
  stopButton.disabled = true;
  setStatus("Camera stopped.");
}

startButton.addEventListener("click", startCamera);
stopButton.addEventListener("click", stopCamera);
addButton.addEventListener("click", addRandomObject);

initExistingObjects();

setupModel().catch((error) => {
  console.error(error);
  setStatus("Failed to load hand tracking model. Check your network and refresh.");
});
