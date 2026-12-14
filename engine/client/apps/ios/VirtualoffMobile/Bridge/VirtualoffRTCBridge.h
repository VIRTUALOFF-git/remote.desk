#import <CoreVideo/CoreVideo.h>
#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

typedef NS_ENUM(NSInteger, VirtualoffSignalState) {
  VirtualoffSignalStateConnecting = 0,
  VirtualoffSignalStateConnected,
  VirtualoffSignalStateFailed,
  VirtualoffSignalStateClosed,
  VirtualoffSignalStateReconnecting,
  VirtualoffSignalStateServerClosed,
  VirtualoffSignalStateTLSCertificateError,
  VirtualoffSignalStateCredentialUnavailable,
  VirtualoffSignalStateServerRestarting,
};

typedef NS_ENUM(NSInteger, VirtualoffConnectionState) {
  VirtualoffConnectionStateConnecting = 0,
  VirtualoffConnectionStateConnected,
  VirtualoffConnectionStateGathering,
  VirtualoffConnectionStateDisconnected,
  VirtualoffConnectionStateFailed,
  VirtualoffConnectionStateClosed,
  VirtualoffConnectionStateIncorrectPassword,
  VirtualoffConnectionStateNoSuchID,
  VirtualoffConnectionStateRemoteUnavailable,
  VirtualoffConnectionStateProxyRelayUnavailable,
};

typedef NS_ENUM(NSInteger, VirtualoffPointerAction) {
  VirtualoffPointerActionMove = 0,
  VirtualoffPointerActionLeftDown,
  VirtualoffPointerActionLeftUp,
  VirtualoffPointerActionRightDown,
  VirtualoffPointerActionRightUp,
  VirtualoffPointerActionMiddleDown,
  VirtualoffPointerActionMiddleUp,
};

typedef NS_ENUM(NSInteger, VirtualoffVideoAdaptationPolicy) {
  VirtualoffVideoAdaptationPolicyFrameRatePriority = 0,
  VirtualoffVideoAdaptationPolicyQualityPriority,
  VirtualoffVideoAdaptationPolicyBalanced,
};

@class VirtualoffRTCBridge;
@class UIImage;

typedef NS_ENUM(NSInteger, VirtualoffTraversalMode) {
  VirtualoffTraversalModeUnknown = 0,
  VirtualoffTraversalModeDirect,
  VirtualoffTraversalModeRelay,
};

typedef struct {
  uint32_t inboundBitrate;
  uint32_t outboundBitrate;
  float lossRate;
} VirtualoffTrafficStats;

/// Value snapshot: no MiniRTC callback-owned memory crosses the main queue.
typedef struct {
  VirtualoffTrafficStats video;
  VirtualoffTrafficStats audio;
  VirtualoffTrafficStats data;
  VirtualoffTrafficStats total;
  double rttMilliseconds;
  BOOL srtpActive;
  VirtualoffTraversalMode traversalMode;
  char relayProtocol[8];
} VirtualoffNetworkStats;

@protocol VirtualoffRTCBridgeDelegate <NSObject>
@optional
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didChangeSignalState:(VirtualoffSignalState)state;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didChangeIdentityStorageError:(BOOL)hasError;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    joinDelivery:(NSString *)status remoteID:(NSString *)remoteID;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didChangeConnectionState:(VirtualoffConnectionState)state
                    remoteID:(NSString *)remoteID
                      detail:(NSString *)detail
    NS_SWIFT_NAME(rtcBridge(_:didChange:remoteID:detail:));
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didProvisionIdentity:(NSString *)identity;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didReceivePixelBuffer:(CVPixelBufferRef)pixelBuffer
                    width:(NSInteger)width
                   height:(NSInteger)height
            captureUptime:(NSTimeInterval)captureUptime;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didReceiveHostName:(NSString *)hostName
            appVersion:(NSString *)appVersion
              platform:(NSString *)platform
          displayNames:(NSArray<NSString *> *)displayNames
          displaySizes:(NSArray<NSValue *> *)displaySizes
 supportsVideoSettings:(BOOL)supportsVideoSettings
 supportsHighFrameRate:(BOOL)supportsHighFrameRate
     supportsTextInput:(BOOL)supportsTextInput
 supportsRelativeMouse:(BOOL)supportsRelativeMouse
   supportsNativeTouch:(BOOL)supportsNativeTouch
     supportsNativePen:(BOOL)supportsNativePen
    supportsMicrophone:(BOOL)supportsMicrophone
      lockOnDisconnect:(nullable NSNumber *)lockOnDisconnect
 otherControllersConnected:(BOOL)otherControllersConnected;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge windowsUnlock:(NSString *)state
           target:(NSString *)target allowBlank:(BOOL)allowBlank;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge disconnectLockResult:(uint32_t)requestID accepted:(BOOL)accepted;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge microphoneRequest:(uint32_t)request
          sharing:(BOOL)sharing error:(NSString *)error;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didReceiveVideoSettingsQuality:(NSInteger)quality
                        frameRate:(NSInteger)frameRate
                       preference:(NSInteger)preference
                        requestID:(uint32_t)requestID
                         accepted:(BOOL)accepted;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didReceivePresence:(NSDictionary<NSString *, NSNumber *> *)presence
               snapshot:(BOOL)snapshot;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didReceiveDisplayResolutions:(NSData *)message;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didFailDisplayResolutionRequest:(uint32_t)requestID;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didReceiveAnnouncementMessage:(NSData *)message;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didFailAnnouncementRequest:(NSString *)requestID;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
      didReceiveCursorShape:(NSInteger)shape
                     bitmap:(nullable UIImage *)bitmap
                    hotspot:(CGPoint)hotspot
             positionUpdate:(BOOL)positionUpdate
              positionValid:(BOOL)positionValid
                          x:(float)x
                          y:(float)y
              visualOffsetX:(float)visualOffsetX
              visualOffsetY:(float)visualOffsetY
               displayIndex:(NSInteger)displayIndex;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didReceiveClipboardText:(NSString *)text;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didReceiveServiceAvailable:(BOOL)available
              interactiveStage:(NSString *)stage;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didSendSecureAttention:(BOOL)success;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didReceivePrivacyStatus:(NSData *)data;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didSendPrivacyRequest:(uint32_t)requestID success:(BOOL)success;
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didUpdateFile:(uint32_t)fileID
             name:(NSString *)name
         progress:(double)progress
          sending:(BOOL)sending
     completedURL:(nullable NSURL *)completedURL
    NS_SWIFT_NAME(rtcBridge(_:didUpdateFile:name:progress:sending:completedURL:));
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didUpdateNetworkStats:(VirtualoffNetworkStats)stats
             localDecoder:(NSString *)decoder
            localEndpoint:(NSString *)localEndpoint
           remoteEndpoint:(NSString *)remoteEndpoint
    NS_SWIFT_NAME(rtcBridge(_:didUpdateNetworkStats:localDecoder:localEndpoint:remoteEndpoint:));
- (void)rtcBridge:(VirtualoffRTCBridge *)bridge
    didUpdateRemoteVideoEncoder:(NSString *)encoder captureMethod:(NSString *)captureMethod;
@end

/// Objective-C++ boundary around the native MiniRTC C API.
///
/// All MiniRTC ownership and calls are serialized internally. Delegate methods
/// are delivered on the main queue so SwiftUI never touches callback threads.
@interface VirtualoffRTCBridge : NSObject
- (instancetype)init NS_UNAVAILABLE;
/// Delivers owned PCM on the player's serial queue, independently of UI delegates.
- (instancetype)initWithAudioQueue:(dispatch_queue_t)queue
                      audioHandler:(void (^)(NSData *pcm, NSTimeInterval receivedAt))handler;
@property(nonatomic) BOOL viewOnly;
@property(atomic) BOOL windowsUnlockPending;
+ (NSString *)gameLayout:(NSString *)request NS_SWIFT_NAME(gameLayout(_:));
+ (NSString *)diagnosticReport:(NSString *)host port:(NSInteger)port lastFailure:(BOOL)failure
    NS_SWIFT_NAME(diagnosticReport(_:port:lastFailure:));
+ (NSString *)historyEndpoint:(NSString *)host port:(NSInteger)port NS_SWIFT_NAME(historyEndpoint(_:port:));
+ (BOOL)isDomainEndpoint:(NSString *)input NS_SWIFT_NAME(isDomainEndpoint(_:));
+ (nullable NSString *)normalizedProxy:(NSString *)input full:(BOOL)full NS_SWIFT_NAME(normalizedProxy(_:full:));
+ (nullable NSString *)directEndpoint:(NSString *)input NS_SWIFT_NAME(directEndpoint(_:));
+ (nullable NSDictionary<NSString *, NSString *> *)deviceTrustInfoForDeviceID:(NSString *)deviceID;

@property(nonatomic, weak, nullable) id<VirtualoffRTCBridgeDelegate> delegate;

// Uses the same release/patch ordering as the desktop controller.
+ (nullable NSString *)availableUpdateForAppVersion:(NSString *)appVersion
                                       releaseJSON:(NSData *)releaseJSON
    NS_SWIFT_NAME(availableUpdate(appVersion:releaseJSON:));

- (void)configureWithSignalHost:(NSString *)host
                     signalPort:(NSInteger)signalPort
                          proxy:(NSString *)proxy full:(BOOL)full;
- (void)setVideoAdaptationPolicy:(VirtualoffVideoAdaptationPolicy)policy;
- (void)sendVideoSettingsWithQuality:(NSInteger)quality
                          frameRate:(NSInteger)frameRate
                         preference:(NSInteger)preference
                          requestID:(uint32_t)requestID
    NS_SWIFT_NAME(sendVideoSettings(quality:frameRate:preference:requestID:));
- (void)requestDisconnectLock:(uint32_t)requestID;
- (void)sendDisplayResolution:(NSInteger)displayID
                  displayKey:(NSString *)displayKey
                       width:(NSInteger)width
                      height:(NSInteger)height
                   requestID:(uint32_t)requestID
    NS_SWIFT_NAME(sendDisplayResolution(displayID:displayKey:width:height:requestID:));
- (void)requestPresenceForRemoteIDs:(NSArray<NSString *> *)remoteIDs
                         subscribe:(BOOL)subscribe
    NS_SWIFT_NAME(requestPresence(remoteIDs:subscribe:));
- (void)invalidatePresence;
- (void)sendAnnouncementRequest:(NSData *)request requestID:(NSString *)requestID
    NS_SWIFT_NAME(sendAnnouncementRequest(_:requestID:));

- (void)connectToRemoteID:(NSString *)remoteID
                 password:(NSString *)password
              expectedKey:(NSString *)expectedKey
                    saved:(BOOL)saved
            windowsUnlock:(BOOL)windowsUnlock
               forceRelay:(BOOL)forceRelay
       displayResolutions:(NSData *)displayResolutions;
- (void)submitWindowsUnlock:(NSString *)target password:(NSString *)password blank:(BOOL)blank
                 completion:(void (^)(BOOL))completion;
- (void)disconnect;
- (void)verifySignalingAfterBackground:(BOOL)afterBackground
    NS_SWIFT_NAME(verifySignaling(afterBackground:));
// Close both session and signaling peers, including automatic reconnection.
- (void)stopNetworking;
- (void)requestKeyFrame;

- (void)gameControl:(NSInteger)control x:(float)x y:(float)y binding:(NSInteger)binding
           pointerX:(float)pointerX pointerY:(float)pointerY
    NS_SWIFT_NAME(gameControl(_:x:y:binding:pointerX:pointerY:));
- (void)sendTouchContacts:(NSArray<NSArray<NSNumber *> *> *)contacts display:(NSInteger)display
    NS_SWIFT_NAME(sendTouch(contacts:display:));
- (void)sendPointerAtX:(float)x
                     y:(float)y
                action:(VirtualoffPointerAction)action
    NS_SWIFT_NAME(sendPointer(x:y:action:));
- (void)sendScrollX:(float)x y:(float)y deltaX:(NSInteger)deltaX
              deltaY:(NSInteger)deltaY;
- (void)sendWindowsKeyCode:(NSUInteger)keyCode isDown:(BOOL)isDown;
- (void)sendKeyChord:(NSUInteger)keyCode modifiers:(NSArray<NSNumber *> *)modifiers;
- (void)sendText:(NSString *)text;
- (void)sendCommittedText:(NSString *)text;
- (void)switchToDisplay:(NSInteger)displayIndex;
+ (BOOL)activatePlaybackAudio;
- (void)setMicrophoneRequest:(uint32_t)request windows:(BOOL)windows;
- (void)setAudioEnabled:(BOOL)enabled;
- (void)sendClipboardText:(NSString *)text completion:(void (^)(BOOL success))completion;
- (uint32_t)sendFileAtURL:(NSURL *)fileURL NS_SWIFT_NAME(sendFile(at:));
- (void)sendSecureAttentionSequence;
- (void)sendPrivacyCommand:(BOOL)enable
                      lock:(BOOL)lock
           blockLocalInput:(BOOL)blockLocalInput
                 requestID:(uint32_t)requestID;

@end

NS_ASSUME_NONNULL_END
