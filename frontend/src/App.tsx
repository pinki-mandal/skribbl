import { GamePage } from './components/GamePage';
import { HomePage } from './components/HomePage';
import { LobbyPage } from './components/LobbyPage';
import { useRoomSession } from './hooks/useRoomSession';

export default function App() {
  const session = useRoomSession();

  if (
    session.room &&
    session.playerId &&
    session.gameState &&
    session.gameState.phase !== 'LOBBY' &&
    session.gameState.phase !== 'STARTING'
  ) {
    return (
      <GamePage
        room={session.room}
        currentPlayerId={session.playerId}
        isSpectator={session.isSpectator}
        isMuted={session.isMuted}
        gameState={session.gameState}
        wordOptions={session.wordOptions}
        roundEndInfo={session.roundEndInfo}
        gameOverInfo={session.gameOverInfo}
        chatMessages={session.chatMessages}
        guessFeedback={session.guessFeedback}
        activeVoteKick={session.activeVoteKick}
        moderationState={session.moderationState}
        moderationNotice={session.moderationNotice}
        completedReplays={session.completedReplays}
        replayLoading={session.replayLoading}
        socketConnected={session.socketConnected}
        pendingAction={session.pendingAction}
        errorMessage={session.errorMessage}
        onClearError={session.clearError}
        onClearModerationNotice={session.clearModerationNotice}
        onChooseWord={session.chooseWord}
        onSendChat={session.sendChat}
        onSendGuess={session.sendGuess}
        onLeaveRoom={session.leaveRoom}
        onKickPlayer={session.kickPlayer}
        onBanPlayer={session.banPlayer}
        onUnbanPlayer={session.unbanPlayer}
        onMutePlayer={session.mutePlayer}
        onStartVoteKick={session.startVoteKick}
        onCastVoteKickVote={session.castVoteKickVote}
        onReportPlayer={session.reportPlayer}
        onRequestModerationState={session.requestModerationState}
        onRequestReplay={session.requestReplay}
      />
    );
  }

  if (session.room && session.playerId) {
    return (
      <LobbyPage
        room={session.room}
        currentPlayerId={session.playerId}
        isSpectator={session.isSpectator}
        socketConnected={session.socketConnected}
        pendingAction={session.pendingAction}
        errorMessage={session.errorMessage}
        onClearError={session.clearError}
        activeVoteKick={session.activeVoteKick}
        moderationState={session.moderationState}
        moderationNotice={session.moderationNotice}
        onClearModerationNotice={session.clearModerationNotice}
        onToggleReady={session.toggleReady}
        onUpdateSettings={session.updateSettings}
        onTransferHost={session.transferHost}
        onStartGame={session.startGame}
        onLeaveRoom={session.leaveRoom}
        onKickPlayer={session.kickPlayer}
        onBanPlayer={session.banPlayer}
        onUnbanPlayer={session.unbanPlayer}
        onMutePlayer={session.mutePlayer}
        onStartVoteKick={session.startVoteKick}
        onCastVoteKickVote={session.castVoteKickVote}
        onReportPlayer={session.reportPlayer}
        onRequestModerationState={session.requestModerationState}
      />
    );
  }

  return (
    <HomePage
      playerName={session.playerName}
      onPlayerNameChange={session.setPlayerName}
      avatar={session.avatar}
      onAvatarChange={session.setAvatar}
      socketConnected={session.socketConnected}
      publicRooms={session.publicRooms}
      pendingAction={session.pendingAction}
      errorMessage={session.errorMessage}
      onClearError={session.clearError}
      inviteParams={session.inviteParams}
      onClearInvite={session.clearInvite}
      onCreateRoom={session.createRoom}
      onJoinRoom={session.joinRoom}
      onJoinAsSpectator={session.joinAsSpectator}
      onQuickJoin={session.quickJoin}
      onRefreshRooms={session.refreshRooms}
    />
  );
}
