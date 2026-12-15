import { useState, type FormEvent } from 'react';
import {
  DEFAULT_ROOM_SETTINGS,
  type RoomSettings,
  type RoomVisibility,
} from '../types/domain';
import { RoomSettingsForm } from './RoomSettingsForm';

interface CreateRoomModalProps {
  isOpen: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onCreate: (visibility: RoomVisibility, settings: RoomSettings) => void;
}

export function CreateRoomModal({
  isOpen,
  isSubmitting,
  onClose,
  onCreate,
}: CreateRoomModalProps) {
  const [visibility, setVisibility] = useState<RoomVisibility>('public');
  const [settings, setSettings] = useState<RoomSettings>(DEFAULT_ROOM_SETTINGS);

  if (!isOpen) return null;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onCreate(visibility, settings);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-room-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 id="create-room-title" className="text-lg font-bold text-white">
              Create Game Room
            </h2>
            <p className="text-xs text-slate-400">
              Configure rules and visibility before launching your lobby.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close create room modal"
            className="rounded-lg border border-slate-800 px-2.5 py-1 text-xs text-slate-400 hover:border-slate-700 hover:text-white"
          >
            Close
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-5">
          <RoomSettingsForm
            settings={settings}
            onChange={setSettings}
            visibility={visibility}
            onVisibilityChange={setVisibility}
            showVisibilityToggle
            disabled={isSubmitting}
          />

          <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-xl border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? 'Creating Room...' : 'Create & Enter Lobby'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
