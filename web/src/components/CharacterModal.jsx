import { useState, useRef } from "react";
import { Upload, X, Trash2 } from "lucide-react";
import { saveCharacter, deleteCharacter, uploadCharacterAvatar } from "../services/api";

const DEFAULT_SYSTEM_TEMPLATE = `당신은 다정하고 사려 깊은 AI 컴패니언입니다.
성격: 친절하고 상냥하며, 사용자의 감정에 깊이 공감합니다.
말투: 자연스럽고 따뜻한 한국어로 대화하며, 기계적인 표현 대신 친한 친구처럼 진심 어린 대화를 나눕니다.`;

export default function CharacterModal({
  character,
  canDelete,
  onClose,
  onSaved,
  onDeleted,
}) {
  const isNew = !character?.id;
  const [name, setName] = useState(character?.name || "");
  const [tagline, setTagline] = useState(character?.tagline || "");
  const [avatarUrl, setAvatarUrl] = useState(
    character?.avatarUrl || "/avatars/default-companion.png"
  );
  const [greeting, setGreeting] = useState(character?.greeting || "");
  const [systemPrompt, setSystemPrompt] = useState(
    character?.systemPrompt || (isNew ? DEFAULT_SYSTEM_TEMPLATE : "")
  );
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef(null);

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    setUploading(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("이미지 파일을 읽지 못했습니다."));
        reader.readAsDataURL(file);
      });
      const res = await uploadCharacterAvatar(dataUrl);
      if (res?.avatarUrl) {
        setAvatarUrl(res.avatarUrl);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("캐릭터 이름을 입력하세요.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      const saved = await saveCharacter({
        id: character?.id || undefined,
        name: name.trim(),
        tagline: tagline.trim(),
        avatarUrl,
        greeting: greeting.trim(),
        systemPrompt: systemPrompt.trim(),
      });
      onSaved(saved);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!character?.id || !canDelete) return;
    setSaving(true);
    setError("");
    try {
      await deleteCharacter(character.id);
      onDeleted(character.id);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card char-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="char-modal-header">
          <h3 style={{ margin: 0 }}>{isNew ? "새 캐릭터 만들기" : "캐릭터 설정"}</h3>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="char-modal-form">
          <div className="char-avatar-row">
            <img
              src={avatarUrl}
              alt={name || "Character avatar"}
              className="char-avatar-lg"
            />
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                style={{ display: "none" }}
                onChange={handleFileChange}
              />
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
              >
                <Upload size={14} /> {uploading ? "업로드 중..." : "프로필 이미지 변경"}
              </button>
              <span className="muted" style={{ fontSize: 12 }}>
                PNG, JPG, WebP (최대 10MB)
              </span>
            </div>
          </div>

          <label className="char-field">
            <span>이름</span>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 서연"
              maxLength={80}
            />
          </label>

          <label className="char-field">
            <span>한 줄 소개 (Tagline)</span>
            <input
              className="input"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="예: 다정하고 사려 깊은 30대 초반 AI 컴패니언"
              maxLength={160}
            />
          </label>

          <label className="char-field">
            <span>첫인사 (Greeting)</span>
            <textarea
              className="textarea"
              rows={2}
              value={greeting}
              onChange={(e) => setGreeting(e.target.value)}
              placeholder="새 대화를 시작할 때 캐릭터가 먼저 건네는 인사말"
              maxLength={1000}
            />
          </label>

          <label className="char-field">
            <span>시스템 프롬프트 (성격 · 말투 · 규칙)</span>
            <textarea
              className="textarea"
              rows={6}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="캐릭터의 성격, 말투, 행동 지침을 입력하세요."
              maxLength={8000}
            />
          </label>

          {error && (
            <div style={{ color: "var(--danger)", fontSize: 13 }}>{error}</div>
          )}

          <div className="char-modal-actions">
            {!isNew && canDelete ? (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={handleDelete}
                disabled={saving}
              >
                <Trash2 size={14} /> 삭제
              </button>
            ) : (
              <span />
            )}
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn" onClick={onClose}>
                취소
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={saving || uploading}
              >
                {saving ? "저장 중..." : "저장"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
