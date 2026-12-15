import { useCallback, useEffect, useRef, useState } from 'react';
import { getSocket } from '../services/socket';
import type {
  AvatarConfig,
  ChatMessage,
  CompletedRoundReplay,
  GameStatePayload,
  PublicRoomSummary,
  ReportReason,
  RoomSettings,
  RoomSnapshot,
  RoomVisibility,
  VoteKickState,
} from '../types/domain';
import type {
  GameOverPayload,
  GuessResultPayload,
  HintUpdatePayload,
  LeaderboardUpdatePayload,
  ModerationResultPayload,
  ModerationStatePayload,
  ReplayDataPayload,
  RoundEndPayload,
  RoundStartPayload,
  SpectatorJoinedPayload,
  SpectatorLeftPayload,
  SpectatorListPayload,
  TimerUpdatePayload,
  WordChosenBroadcastPayload,
  WordOptionsPayload,
} from '../types/socket';
import {
  clearInviteFromUrl,
  clearRoomSession,
  loadPlayerProfile,
  loadRoomSession,
  parseInviteFromUrl,
  savePlayerProfile,
  saveRoomSession,
  type InviteParams,
} from '../utils/session';

export function useRoomSession() {
  const initialProfile = loadPlayerProfile();

  const [playerName, setPlayerName] = useState<string>(initialProfile.playerName);
  const [avatar, setAvatar] = useState<AvatarConfig>(initialProfile.avatar);
  const [socketConnected, setSocketConnected] = useState<boolean>(false);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [inviteParams, setInviteParams] = useState<InviteParams | null>(() =>
    parseInviteFromUrl()
  );

  // Phase 3 game state
  const [gameState, setGameState] = useState<GameStatePayload | null>(null);
  const [wordOptions, setWordOptions] = useState<string[]>([]);
  const [roundEndInfo, setRoundEndInfo] = useState<RoundEndPayload | null>(null);
  const [gameOverInfo, setGameOverInfo] = useState<GameOverPayload | null>(null);

  // Phase 5 chat & guess state
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [guessFeedback, setGuessFeedback] = useState<GuessResultPayload | null>(null);

  // Phase 6 moderation, spectator & replay state
  const [activeVoteKick, setActiveVoteKick] = useState<VoteKickState | null>(null);
  const [moderationState, setModerationState] = useState<ModerationStatePayload | null>(null);
  const [moderationNotice, setModerationNotice] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [completedReplays, setCompletedReplays] = useState<CompletedRoundReplay[]>([]);
  const [replayLoading, setReplayLoading] = useState<boolean>(false);

  const playerIdRef = useRef<string | null>(null);
  useEffect(() => {
    playerIdRef.current = playerId;
  }, [playerId]);

  useEffect(() => {
    savePlayerProfile(playerName, avatar);
  }, [playerName, avatar]);

  useEffect(() => {
    const socket = getSocket();

    const onConnect = () => {
      setSocketConnected(true);
      const savedSession = loadRoomSession();
      if (savedSession) {
        socket.emit('join_room', {
          roomCode: savedSession.roomCode,
          playerName: savedSession.playerName,
          playerId: savedSession.playerId,
          reconnectToken: savedSession.reconnectToken,
        });
      } else {
        socket.emit('room_list');
      }
    };

    const onDisconnect = () => {
      setSocketConnected(false);
    };

    const onConnectError = () => {
      setSocketConnected(false);
      setPendingAction(null);
      setErrorMessage('Unable to reach the game server. Retrying...');
    };

    const onRoomEntered = (payload: {
      room: RoomSnapshot;
      playerId: string;
      reconnectToken: string;
      chatHistory?: ChatMessage[];
    }) => {
      setRoom(payload.room);
      setPlayerId(payload.playerId);
      setPendingAction(null);
      setErrorMessage(null);
      setInviteParams(null);
      clearInviteFromUrl();

      const self =
        payload.room.players.find((p) => p.id === payload.playerId) ??
        payload.room.spectators.find((s) => s.id === payload.playerId);
      saveRoomSession({
        roomCode: payload.room.code,
        playerId: payload.playerId,
        reconnectToken: payload.reconnectToken,
        playerName: self?.username ?? '',
      });

      if (payload.chatHistory) {
        setChatMessages(payload.chatHistory);
      }

      if (payload.room.phase === 'LOBBY') {
        setGameState(null);
        setWordOptions([]);
        setRoundEndInfo(null);
        setGameOverInfo(null);
        setGuessFeedback(null);
        setCompletedReplays([]);
      } else {
        socket.emit('request_replay');
      }

      if (payload.room.hostId === payload.playerId) {
        socket.emit('request_moderation_state');
      } else {
        setModerationState(null);
      }
    };

    const onJoinError = (payload: { message: string }) => {
      setPendingAction(null);
      clearRoomSession();
      setRoom(null);
      setPlayerId(null);
      setGameState(null);
      setWordOptions([]);
      setRoundEndInfo(null);
      setGameOverInfo(null);
      setChatMessages([]);
      setGuessFeedback(null);
      setActiveVoteKick(null);
      setModerationState(null);
      setCompletedReplays([]);
      setErrorMessage(payload.message);
    };

    const onRoomUpdated = (payload: { room: RoomSnapshot }) => {
      setRoom(payload.room);
      setPendingAction(null);
      if (payload.room.hostId === playerIdRef.current) {
        socket.emit('request_moderation_state');
      }
    };

    const onRoomList = (payload: { rooms: PublicRoomSummary[] }) => {
      setPublicRooms(payload.rooms);
    };

    const onGameStartRejected = (payload: { reason: string }) => {
      setPendingAction(null);
      setErrorMessage(payload.reason);
    };

    const onRoomError = (payload: { message: string }) => {
      setPendingAction(null);
      setErrorMessage(payload.message);
    };

    const onGameState = (payload: GameStatePayload) => {
      setGameState(payload);
      setPendingAction(null);
      if (payload.phase === 'WORD_SELECTION' && payload.isDrawer && payload.wordOptions) {
        setWordOptions(payload.wordOptions);
      } else if (payload.phase !== 'WORD_SELECTION' || !payload.isDrawer) {
        setWordOptions([]);
      }
      if (payload.phase !== 'TURN_END') {
        setRoundEndInfo(null);
      }
    };

    const onRoundStart = (payload: RoundStartPayload) => {
      setRoundEndInfo(null);
      setWordOptions([]);
      setGuessFeedback(null);
      setGameState((prev) =>
        prev
          ? {
              ...prev,
              phase: 'WORD_SELECTION',
              currentRound: payload.round,
              totalRounds: payload.totalRounds,
              currentDrawerId: payload.drawerId,
              currentDrawerName: payload.drawerName,
              currentDrawerAvatar: payload.drawerAvatar,
              turnOrder: payload.turnOrder,
              gameMode: payload.gameMode,
              category: payload.category,
              maskedWord: null,
              wordLengths: [],
              hintsRevealed: 0,
              hintsTotal: 0,
              remainingSeconds: payload.selectionSeconds,
              totalSeconds: payload.selectionSeconds,
              phaseEndsAtMs: payload.phaseEndsAtMs,
              secretWord: null,
            }
          : prev
      );
    };

    const onWordOptions = (payload: WordOptionsPayload) => {
      setWordOptions(payload.options);
    };

    const onWordChosen = (payload: WordChosenBroadcastPayload) => {
      setWordOptions([]);
      setPendingAction(null);
      setGameState((prev) =>
        prev
          ? {
              ...prev,
              phase: 'DRAWING',
              maskedWord: payload.maskedWord,
              wordLengths: payload.wordLengths,
              hintsRevealed: 0,
              hintsTotal: payload.hintsTotal,
              category: prev.isDrawer ? prev.category : payload.category,
              gameMode: payload.gameMode,
              remainingSeconds: payload.drawTimeSeconds,
              totalSeconds: payload.drawTimeSeconds,
              phaseEndsAtMs: payload.phaseEndsAtMs,
            }
          : prev
      );
    };

    const onTimerUpdate = (payload: TimerUpdatePayload) => {
      setGameState((prev) =>
        prev
          ? {
              ...prev,
              phase: payload.phase,
              remainingSeconds: payload.remainingSeconds,
              totalSeconds: payload.totalSeconds,
              phaseEndsAtMs: payload.phaseEndsAtMs,
            }
          : prev
      );
    };

    const onHintUpdate = (payload: HintUpdatePayload) => {
      setGameState((prev) =>
        prev
          ? {
              ...prev,
              maskedWord: payload.maskedWord,
              hintsRevealed: payload.hintsRevealed,
              hintsTotal: payload.hintsTotal,
            }
          : prev
      );
    };

    const onRoundEnd = (payload: RoundEndPayload) => {
      setWordOptions([]);
      setGuessFeedback(null);
      setRoundEndInfo(payload);
      socket.emit('request_replay');
      setGameState((prev) =>
        prev
          ? {
              ...prev,
              phase: 'TURN_END',
              revealedWord: payload.revealedWord,
              turnEndReason: payload.reason,
              players: payload.leaderboard,
              remainingSeconds: payload.nextTurnInSeconds,
              totalSeconds: payload.nextTurnInSeconds,
            }
          : prev
      );
    };

    const onGameOver = (payload: GameOverPayload) => {
      setWordOptions([]);
      setRoundEndInfo(null);
      setGameOverInfo(payload);
      socket.emit('request_replay');
      setGameState((prev) =>
        prev
          ? {
              ...prev,
              phase: 'GAME_END',
              gameOverReason: payload.reason,
              winner: payload.winner,
              rankings: payload.rankings,
              players: payload.rankings,
              remainingSeconds: 0,
            }
          : prev
      );
    };

    const onChatMessage = (payload: ChatMessage) => {
      setChatMessages((prev) => [...prev.slice(-99), payload]);
    };

    const onChatHistory = (payload: { messages: ChatMessage[] }) => {
      setChatMessages(payload.messages);
    };

    const onGuessResult = (payload: GuessResultPayload) => {
      setGuessFeedback(payload);
    };

    const onLeaderboardUpdate = (payload: LeaderboardUpdatePayload) => {
      setGameState((prev) =>
        prev
          ? {
              ...prev,
              players: payload.leaderboard,
            }
          : prev
      );
    };

    const onVoteKickUpdate = (payload: { roomCode: string; votekick: VoteKickState }) => {
      if (payload.votekick.status === 'active') {
        setActiveVoteKick(payload.votekick);
      } else {
        setActiveVoteKick(payload.votekick);
        setTimeout(() => {
          setActiveVoteKick((current) =>
            current && current.id === payload.votekick.id && current.status !== 'active'
              ? null
              : current
          );
        }, 2500);
      }
    };

    const onModerationResult = (payload: ModerationResultPayload) => {
      setPendingAction(null);
      const isEvicted =
        payload.ok &&
        (payload.action === 'kick' ||
          payload.action === 'ban' ||
          payload.action === 'votekick_passed') &&
        !payload.room &&
        (!payload.targetPlayerId || payload.targetPlayerId === playerIdRef.current);

      if (isEvicted) {
        clearRoomSession();
        setRoom(null);
        setPlayerId(null);
        setGameState(null);
        setWordOptions([]);
        setRoundEndInfo(null);
        setGameOverInfo(null);
        setChatMessages([]);
        setGuessFeedback(null);
        setActiveVoteKick(null);
        setModerationState(null);
        setCompletedReplays([]);
        setErrorMessage(payload.message);
        return;
      }

      if (payload.room) {
        setRoom(payload.room);
      }
      setModerationNotice({ ok: payload.ok, message: payload.message });
    };

    const onModerationState = (payload: ModerationStatePayload) => {
      setModerationState(payload);
    };

    const onSpectatorJoined = (payload: SpectatorJoinedPayload) => {
      setRoom(payload.room);
    };

    const onSpectatorLeft = (payload: SpectatorLeftPayload) => {
      setRoom(payload.room);
    };

    const onSpectatorList = (payload: SpectatorListPayload) => {
      setRoom((prev) =>
        prev && prev.code === payload.roomCode
          ? { ...prev, spectators: payload.spectators }
          : prev
      );
    };

    const onReplayData = (payload: ReplayDataPayload) => {
      setReplayLoading(false);
      setCompletedReplays((prev) => {
        if (payload.replays.length > 1) {
          return payload.replays;
        }
        if (payload.replays.length === 1 && prev.length === 0) {
          return payload.replays;
        }
        if (payload.replays.length === 0) {
          return prev;
        }
        const incoming = payload.replays[0];
        const exists = prev.some((r) => r.replayId === incoming.replayId);
        return exists
          ? prev.map((r) => (r.replayId === incoming.replayId ? incoming : r))
          : [...prev, incoming].sort((a, b) => a.turnIndex - b.turnIndex);
      });
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.on('room_created', onRoomEntered);
    socket.on('room_joined', onRoomEntered);
    socket.on('join_error', onJoinError);
    socket.on('player_joined', onRoomUpdated);
    socket.on('player_left', onRoomUpdated);
    socket.on('player_ready', onRoomUpdated);
    socket.on('player_unready', onRoomUpdated);
    socket.on('player_connection_changed', onRoomUpdated);
    socket.on('room_settings_updated', onRoomUpdated);
    socket.on('host_changed', onRoomUpdated);
    socket.on('game_start_accepted', onRoomUpdated);
    socket.on('game_start_rejected', onGameStartRejected);
    socket.on('room_list', onRoomList);
    socket.on('room_error', onRoomError);
    socket.on('game_state', onGameState);
    socket.on('round_start', onRoundStart);
    socket.on('word_options', onWordOptions);
    socket.on('word_chosen', onWordChosen);
    socket.on('timer_update', onTimerUpdate);
    socket.on('hint_update', onHintUpdate);
    socket.on('round_end', onRoundEnd);
    socket.on('game_over', onGameOver);
    socket.on('chat_message', onChatMessage);
    socket.on('chat_history', onChatHistory);
    socket.on('guess_result', onGuessResult);
    socket.on('leaderboard_update', onLeaderboardUpdate);
    socket.on('votekick_update', onVoteKickUpdate);
    socket.on('moderation_result', onModerationResult);
    socket.on('moderation_state', onModerationState);
    socket.on('spectator_joined', onSpectatorJoined);
    socket.on('spectator_left', onSpectatorLeft);
    socket.on('spectator_list', onSpectatorList);
    socket.on('replay_data', onReplayData);

    socket.connect();

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.off('room_created', onRoomEntered);
      socket.off('room_joined', onRoomEntered);
      socket.off('join_error', onJoinError);
      socket.off('player_joined', onRoomUpdated);
      socket.off('player_left', onRoomUpdated);
      socket.off('player_ready', onRoomUpdated);
      socket.off('player_unready', onRoomUpdated);
      socket.off('player_connection_changed', onRoomUpdated);
      socket.off('room_settings_updated', onRoomUpdated);
      socket.off('host_changed', onRoomUpdated);
      socket.off('game_start_accepted', onRoomUpdated);
      socket.off('game_start_rejected', onGameStartRejected);
      socket.off('room_list', onRoomList);
      socket.off('room_error', onRoomError);
      socket.off('game_state', onGameState);
      socket.off('round_start', onRoundStart);
      socket.off('word_options', onWordOptions);
      socket.off('word_chosen', onWordChosen);
      socket.off('timer_update', onTimerUpdate);
      socket.off('hint_update', onHintUpdate);
      socket.off('round_end', onRoundEnd);
      socket.off('game_over', onGameOver);
      socket.off('chat_message', onChatMessage);
      socket.off('chat_history', onChatHistory);
      socket.off('guess_result', onGuessResult);
      socket.off('leaderboard_update', onLeaderboardUpdate);
      socket.off('votekick_update', onVoteKickUpdate);
      socket.off('moderation_result', onModerationResult);
      socket.off('moderation_state', onModerationState);
      socket.off('spectator_joined', onSpectatorJoined);
      socket.off('spectator_left', onSpectatorLeft);
      socket.off('spectator_list', onSpectatorList);
      socket.off('replay_data', onReplayData);
      socket.disconnect();
    };
  }, []);

  const createRoom = useCallback(
    (visibility: RoomVisibility, settings: RoomSettings) => {
      setErrorMessage(null);
      setPendingAction('create_room');
      getSocket().emit('create_room', {
        playerName,
        avatar,
        visibility,
        settings,
      });
    },
    [playerName, avatar]
  );

  const joinRoom = useCallback(
    (roomCode: string, inviteToken?: string, role: 'player' | 'spectator' = 'player') => {
      setErrorMessage(null);
      setPendingAction(role === 'spectator' ? 'join_spectator' : 'join_room');
      if (role === 'spectator') {
        getSocket().emit('join_as_spectator', {
          roomCode,
          playerName,
          avatar,
          inviteToken,
        });
      } else {
        getSocket().emit('join_room', {
          roomCode,
          playerName,
          avatar,
          inviteToken,
        });
      }
    },
    [playerName, avatar]
  );

  const joinAsSpectator = useCallback(
    (roomCode: string, inviteToken?: string) => {
      joinRoom(roomCode, inviteToken, 'spectator');
    },
    [joinRoom]
  );

  const quickJoin = useCallback(() => {
    setErrorMessage(null);
    setPendingAction('quick_join');
    getSocket().emit('quick_join', {
      playerName,
      avatar,
    });
  }, [playerName, avatar]);

  const leaveRoom = useCallback(() => {
    clearRoomSession();
    setRoom(null);
    setPlayerId(null);
    setGameState(null);
    setWordOptions([]);
    setRoundEndInfo(null);
    setGameOverInfo(null);
    setChatMessages([]);
    setGuessFeedback(null);
    setActiveVoteKick(null);
    setModerationState(null);
    setModerationNotice(null);
    setCompletedReplays([]);
    setPendingAction(null);
    setErrorMessage(null);
    getSocket().emit('leave_room');
    getSocket().emit('room_list');
  }, []);

  const toggleReady = useCallback((nextReady: boolean) => {
    setErrorMessage(null);
    setPendingAction('ready');
    getSocket().emit(nextReady ? 'player_ready' : 'player_unready');
  }, []);

  const updateSettings = useCallback((settings: RoomSettings) => {
    setErrorMessage(null);
    setPendingAction('update_settings');
    getSocket().emit('update_room_settings', { settings });
  }, []);

  const transferHost = useCallback((targetPlayerId: string) => {
    setErrorMessage(null);
    setPendingAction('transfer_host');
    getSocket().emit('transfer_host', { targetPlayerId });
  }, []);

  const startGame = useCallback(() => {
    setErrorMessage(null);
    setPendingAction('start_game');
    getSocket().emit('start_game');
  }, []);

  const chooseWord = useCallback((word: string) => {
    setErrorMessage(null);
    setPendingAction('choose_word');
    getSocket().emit('word_chosen', { word });
  }, []);

  const requestGameState = useCallback(() => {
    getSocket().emit('request_game_state');
  }, []);

  const sendChat = useCallback((message: string) => {
    getSocket().emit('chat', { message });
  }, []);

  const sendGuess = useCallback((text: string) => {
    getSocket().emit('guess', { text });
  }, []);

  const refreshRooms = useCallback(() => {
    getSocket().emit('room_list');
  }, []);

  const clearError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  const clearInvite = useCallback(() => {
    setInviteParams(null);
    clearInviteFromUrl();
  }, []);

  const kickPlayer = useCallback((targetPlayerId: string) => {
    setModerationNotice(null);
    getSocket().emit('kick_player', { targetPlayerId });
  }, []);

  const banPlayer = useCallback((targetPlayerId: string, reason?: string) => {
    setModerationNotice(null);
    getSocket().emit('ban_player', { targetPlayerId, reason });
  }, []);

  const unbanPlayer = useCallback(
    (target: { username?: string; targetPlayerId?: string }) => {
      setModerationNotice(null);
      getSocket().emit('unban_player', target);
    },
    []
  );

  const mutePlayer = useCallback((targetPlayerId: string, muted: boolean) => {
    setModerationNotice(null);
    getSocket().emit(muted ? 'mute_player' : 'unmute_player', { targetPlayerId });
  }, []);

  const startVoteKick = useCallback((targetPlayerId: string, reason?: string) => {
    setModerationNotice(null);
    getSocket().emit('start_votekick', { targetPlayerId, reason });
  }, []);

  const castVoteKickVote = useCallback((vote: 'yes' | 'no') => {
    getSocket().emit('cast_votekick_vote', { vote });
  }, []);

  const reportPlayer = useCallback(
    (targetPlayerId: string, reason: ReportReason, description?: string) => {
      setModerationNotice(null);
      getSocket().emit('report_player', { targetPlayerId, reason, description });
    },
    []
  );

  const requestModerationState = useCallback(() => {
    getSocket().emit('request_moderation_state');
  }, []);

  const requestReplay = useCallback((roundIndex?: number) => {
    setReplayLoading(true);
    getSocket().emit('request_replay', roundIndex !== undefined ? { roundIndex } : undefined);
  }, []);

  const clearModerationNotice = useCallback(() => {
    setModerationNotice(null);
  }, []);

  const isSpectator = Boolean(
    gameState?.isSpectator ||
      room?.spectators.some((spectator) => spectator.id === playerId)
  );
  const selfSnapshot =
    room?.players.find((p) => p.id === playerId) ??
    room?.spectators.find((s) => s.id === playerId) ??
    null;
  const isMuted = Boolean(selfSnapshot?.isMuted);

  return {
    playerName,
    setPlayerName,
    avatar,
    setAvatar,
    socketConnected,
    room,
    playerId,
    isSpectator,
    isMuted,
    publicRooms,
    pendingAction,
    errorMessage,
    clearError,
    inviteParams,
    clearInvite,
    gameState,
    wordOptions,
    roundEndInfo,
    gameOverInfo,
    chatMessages,
    guessFeedback,
    activeVoteKick,
    moderationState,
    moderationNotice,
    clearModerationNotice,
    completedReplays,
    replayLoading,
    createRoom,
    joinRoom,
    joinAsSpectator,
    quickJoin,
    leaveRoom,
    toggleReady,
    updateSettings,
    transferHost,
    startGame,
    chooseWord,
    requestGameState,
    sendChat,
    sendGuess,
    refreshRooms,
    kickPlayer,
    banPlayer,
    unbanPlayer,
    mutePlayer,
    startVoteKick,
    castVoteKickVote,
    reportPlayer,
    requestModerationState,
    requestReplay,
  };
}
