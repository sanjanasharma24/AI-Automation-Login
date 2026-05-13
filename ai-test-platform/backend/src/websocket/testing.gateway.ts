import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger } from '@nestjs/common';

@WebSocketGateway({
  cors: { origin: '*', credentials: true },
  namespace: '/testing',
})
export class TestingGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(TestingGateway.name);

  handleConnection(client: Socket) {
    this.logger.log(`Client connected: ${client.id}`);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected: ${client.id}`);
  }

  @SubscribeMessage('joinExecution')
  handleJoinExecution(@ConnectedSocket() client: Socket, @MessageBody() data: { executionId: string }) {
    client.join(`execution:${data.executionId}`);
    return { event: 'joined', data: `Joined execution ${data.executionId}` };
  }

  @SubscribeMessage('joinSession')
  handleJoinSession(@ConnectedSocket() client: Socket, @MessageBody() data: { sessionId: string }) {
    client.join(`session:${data.sessionId}`);
    return { event: 'joined', data: `Joined session ${data.sessionId}` };
  }

  emitExecutionProgress(executionId: string, data: any) {
    this.server.to(`execution:${executionId}`).emit('executionProgress', data);
  }

  emitTestResult(executionId: string, result: any) {
    this.server.to(`execution:${executionId}`).emit('testResult', result);
  }

  emitExecutionComplete(executionId: string, summary: any) {
    this.server.to(`execution:${executionId}`).emit('executionComplete', summary);
  }

  emitRecordingAction(sessionId: string, action: any) {
    this.server.to(`session:${sessionId}`).emit('recordingAction', action);
  }

  emitAiProgress(sessionId: string, progress: any) {
    this.server.to(`session:${sessionId}`).emit('aiProgress', progress);
  }

  broadcast(event: string, data: any) {
    this.server.emit(event, data);
  }
}
