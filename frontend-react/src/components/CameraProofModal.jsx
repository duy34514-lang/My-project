import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, parseApiError } from "../lib/api.js";
import "../styles/applied-jobs.css";

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export default function CameraProofModal({
  requestItem,
  kind = "checkin",
  onClose,
  onSubmitted,
}) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [coords, setCoords] = useState(null);
  const [gpsLoading, setGpsLoading] = useState(true);
  const [gpsError, setGpsError] = useState("");

  const [snapshotBlob, setSnapshotBlob] = useState(null);
  const [snapshotPreviewUrl, setSnapshotPreviewUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const requestGps = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsError("Trình duyệt không hỗ trợ định vị GPS.");
      setGpsLoading(false);
      return;
    }
    setGpsLoading(true);
    setGpsError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setGpsLoading(false);
      },
      () => {
        setGpsError("Không thể lấy tọa độ GPS. Hãy bật quyền Vị trí trên trình duyệt.");
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, []);

  useEffect(() => {
    let active = true;

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (active) {
          setCameraError(
            "Trình duyệt không hỗ trợ mở camera trực tiếp (WebRTC getUserMedia)."
          );
        }
        return;
      }

      try {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: "environment",
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { width: { ideal: 1280 }, height: { ideal: 720 } },
              audio: false,
            });
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          }
        }
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraReady(true);
      } catch {
        if (active) {
          setCameraError(
            "Không truy cập được Camera. Vui lòng cấp quyền Camera và thử lại."
          );
        }
      }
    };

    startCamera();
    Promise.resolve().then(() => {
      if (active) requestGps();
    });

    return () => {
      active = false;
      stopCamera();
    };
  }, [requestGps, stopCamera]);

  useEffect(() => {
    return () => {
      if (snapshotPreviewUrl) URL.revokeObjectURL(snapshotPreviewUrl);
    };
  }, [snapshotPreviewUrl]);

  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === "Escape" && !submitting) {
        stopCamera();
        onClose();
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [onClose, stopCamera, submitting]);

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || !cameraReady || !coords) return;

    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    const scale = vw > 1280 ? 1280 / vw : 1;
    const w = Math.round(vw * scale);
    const h = Math.round(vh * scale);

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, w, h);

    // Stamp shift code, live timestamp, and GPS coordinates directly onto canvas
    const barH = Math.max(56, Math.round(h * 0.12));
    ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
    ctx.fillRect(0, h - barH, w, barH);

    const fontSize = Math.max(14, Math.round(h * 0.028));
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold ${fontSize}px sans-serif`;
    const label = kind === "checkin" ? "CHECK-IN" : "CHECK-OUT";
    const nowText = new Date().toLocaleString("vi-VN", { hour12: false });
    ctx.fillText(
      `CA #${requestItem.id} • ${label} • ${nowText}`,
      14,
      h - barH + fontSize + 6
    );
    ctx.fillStyle = "#fdba74";
    ctx.font = `${Math.max(12, fontSize - 2)}px sans-serif`;
    ctx.fillText(
      `GPS: Lat ${coords.lat.toFixed(6)} | Lng ${coords.lng.toFixed(6)}`,
      14,
      h - 10
    );

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        if (snapshotPreviewUrl) URL.revokeObjectURL(snapshotPreviewUrl);
        setSnapshotBlob(blob);
        setSnapshotPreviewUrl(URL.createObjectURL(blob));
        setSubmitError("");
      },
      "image/jpeg",
      0.95
    );
  };

  const handleRetake = () => {
    if (snapshotPreviewUrl) URL.revokeObjectURL(snapshotPreviewUrl);
    setSnapshotBlob(null);
    setSnapshotPreviewUrl("");
    setSubmitError("");
  };

  const handleConfirmUpload = async () => {
    if (!snapshotBlob || !coords || submitting) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      const formData = new FormData();
      formData.append("file", snapshotBlob, `${kind}_${requestItem.id}.jpg`);
      const uploadRes = await apiFetch("/api/uploads/proof", {
        method: "POST",
        body: formData,
      });
      if (!uploadRes.ok) {
        throw new Error(
          await parseApiError(uploadRes, "Không thể tải lên ảnh bằng chứng")
        );
      }
      const uploaded = await uploadRes.json();
      const imgUrl = uploaded.item?.path;
      if (!imgUrl) throw new Error("Server không trả đường dẫn ảnh bằng chứng");

      const endpoint =
        kind === "checkin"
          ? `/api/job-requests/${requestItem.id}/checkin`
          : `/api/job-requests/${requestItem.id}/checkout`;

      const res = await apiFetch(endpoint, {
        method: "POST",
        body: JSON.stringify({
          img_url: imgUrl,
          lat: coords.lat,
          lng: coords.lng,
        }),
      });
      if (!res.ok) {
        throw new Error(
          await parseApiError(res, "Không thể lưu xác thực ca làm việc")
        );
      }
      const updated = await res.json();
      stopCamera();
      window.dispatchEvent(new Event("job-requests-updated"));
      onSubmitted?.(updated);
    } catch (err) {
      setSubmitError(err.message || "Xác thực thất bại");
    } finally {
      setSubmitting(false);
    }
  };

  const postLat = requestItem.post?.lat;
  const postLng = requestItem.post?.lng;
  const distMeters =
    coords && postLat != null && postLng != null
      ? haversineMeters(postLat, postLng, coords.lat, coords.lng)
      : null;

  return (
    <div
      className="ap-cam-overlay"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          stopCamera();
          onClose();
        }
      }}
    >
      <div className="ap-cam-card">
        <div className="ap-cam-header">
          <div>
            <h3>
              {kind === "checkin"
                ? "Chụp ảnh Check-in vào ca"
                : "Chụp ảnh Check-out kết thúc ca"}
            </h3>
            <p>
              Ảnh chụp trực tiếp từ Camera &amp; tự đóng dấu GPS + thời gian thực
            </p>
          </div>
          <button
            type="button"
            className="ap-cam-close"
            disabled={submitting}
            onClick={() => {
              stopCamera();
              onClose();
            }}
          >
            <i className="bi bi-x-lg"></i>
          </button>
        </div>

        <div className="ap-cam-gps-bar">
          {gpsLoading ? (
            <span className="ap-gps-pill neutral">
              <i className="bi bi-crosshair"></i> Đang lấy tọa độ GPS...
            </span>
          ) : gpsError ? (
            <span className="ap-gps-pill danger">
              <i className="bi bi-exclamation-triangle-fill"></i> {gpsError}
              <button type="button" onClick={requestGps} className="ap-gps-retry">
                Thử lại GPS
              </button>
            </span>
          ) : distMeters !== null ? (
            <span
              className={`ap-gps-pill ${
                distMeters <= 200 ? "valid" : "warning"
              }`}
            >
              <i className="bi bi-geo-alt-fill"></i>
              {distMeters <= 200
                ? `GPS hợp lệ (Cách điểm làm ${distMeters}m)`
                : `GPS lệch ${distMeters}m (> 200m) — vẫn chụp được & ghi nhận cảnh báo`}
            </span>
          ) : (
            <span className="ap-gps-pill valid">
              <i className="bi bi-geo-alt-fill"></i> Đã lấy GPS: Lat{" "}
              {coords?.lat} | Lng {coords?.lng}
            </span>
          )}
        </div>

        <div className="ap-cam-stage">
          {cameraError ? (
            <div className="ap-cam-error-box">
              <i className="bi bi-camera-video-off"></i>
              <p>{cameraError}</p>
            </div>
          ) : snapshotPreviewUrl ? (
            <img
              src={snapshotPreviewUrl}
              alt="Ảnh bằng chứng vừa chụp"
              className="ap-cam-preview-img"
            />
          ) : (
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="ap-cam-video"
            />
          )}
        </div>

        {submitError && <div className="ap-cam-submit-err">{submitError}</div>}

        <div className="ap-cam-footer">
          {!snapshotPreviewUrl ? (
            <>
              <button
                type="button"
                className="ap-btn-secondary"
                onClick={() => {
                  stopCamera();
                  onClose();
                }}
              >
                Hủy
              </button>
              <button
                type="button"
                className="ap-btn-primary"
                disabled={!cameraReady || !coords}
                onClick={handleCapture}
              >
                <i className="bi bi-camera-fill"></i>
                <span>Chụp ảnh trực tiếp</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="ap-btn-secondary"
                disabled={submitting}
                onClick={handleRetake}
              >
                Chụp lại
              </button>
              <button
                type="button"
                className="ap-btn-primary"
                disabled={submitting}
                onClick={handleConfirmUpload}
              >
                <i className="bi bi-check-circle-fill"></i>
                <span>
                  {submitting ? "Đang gửi xác thực..." : "Xác nhận & Gửi ảnh"}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
