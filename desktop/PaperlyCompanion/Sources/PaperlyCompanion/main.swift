import AppKit
import WebKit

private let companionLogPath = "/tmp/paperly-companion.log"

private func companionLog(_ message: String) {
  let formatter = ISO8601DateFormatter()
  formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  let line = "\(formatter.string(from: Date())) \(message)\n"
  let data = Data(line.utf8)
  if !FileManager.default.fileExists(atPath: companionLogPath) {
    FileManager.default.createFile(atPath: companionLogPath, contents: data)
    return
  }
  guard let handle = try? FileHandle(forWritingTo: URL(fileURLWithPath: companionLogPath)) else { return }
  defer { try? handle.close() }
  do {
    try handle.seekToEnd()
    try handle.write(contentsOf: data)
  } catch { }
}

@MainActor
final class ReaderPanel: NSPanel {
  var magnifyHandler: ((NSEvent) -> Void)?
  var titleDragEnabled: (() -> Bool)?
  private var lastScrollLog = 0.0
  override var canBecomeKey: Bool { true }
  override var canBecomeMain: Bool { false }

  func isTitleDragPoint(_ point: NSPoint) -> Bool {
    let topInset = frame.height - point.y
    return titleDragEnabled?() == true && topInset > 16 && topInset <= 44
      && point.x > 16 && point.x < frame.width - 88
  }

  override func sendEvent(_ event: NSEvent) {
    if event.type == .magnify {
      companionLog("panel-magnify key=\(isKeyWindow) active=\(NSApp.isActive) phase=\(event.phase.rawValue) delta=\(event.magnification) point=\(event.locationInWindow)")
      magnifyHandler?(event)
      return
    }
    if event.type == .leftMouseDown {
      makeKey()
      companionLog("panel-click key=\(isKeyWindow) active=\(NSApp.isActive) responder=\(String(describing: firstResponder.map { type(of: $0) }))")
      // WKWebView consumes background mouse events, so AppKit's implicit
      // background dragging never reaches the borderless reader panel.
      // Reserve the title strip explicitly, leaving the 16pt resize hot zones
      // and the right-hand flag/minimize controls to their normal handlers.
      let point = event.locationInWindow
      if isTitleDragPoint(point) {
        companionLog("window-drag start frame=\(frame)")
        NSCursor.closedHand.set()
        performDrag(with: event)
        NSCursor.arrow.set()
        companionLog("window-drag end frame=\(frame)")
        return
      }
    }
    if event.type == .scrollWheel, event.timestamp - lastScrollLog > 0.3 {
      lastScrollLog = event.timestamp
      companionLog("panel-scroll key=\(isKeyWindow) active=\(NSApp.isActive) ctrl=\(event.modifierFlags.contains(.control)) deltaY=\(event.scrollingDeltaY)")
    }
    super.sendEvent(event)
  }
}

@MainActor
final class ReaderBubbleButton: NSButton {
  var exitHandler: (() -> Void)?
  var moveHandler: ((NSPoint) -> Void)?
  private var hoverArea: NSTrackingArea?
  private var hintTimer: Timer?
  private var hintWindow: NSPanel?
  private var dragStartMouse = NSPoint.zero
  private var dragStartFrame = NSRect.zero
  private var isDraggingBubble = false

  override func updateTrackingAreas() {
    if let hoverArea { removeTrackingArea(hoverArea) }
    let area = NSTrackingArea(rect: .zero, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self)
    addTrackingArea(area)
    hoverArea = area
    super.updateTrackingAreas()
  }

  override func mouseEntered(with event: NSEvent) {
    NSCursor.openHand.set()
    hideHint()
    hintTimer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: false) { [weak self] _ in
      Task { @MainActor in self?.showHint() }
    }
  }

  override func mouseExited(with event: NSEvent) {
    hideHint()
    if !isDraggingBubble { NSCursor.arrow.set() }
  }

  override func mouseDown(with event: NSEvent) {
    hideHint()
    guard let window else { return }
    dragStartMouse = NSEvent.mouseLocation
    dragStartFrame = window.frame
    isDraggingBubble = false
    NSCursor.closedHand.set()
  }

  override func mouseDragged(with event: NSEvent) {
    guard let window else { return }
    let current = NSEvent.mouseLocation
    let deltaX = current.x - dragStartMouse.x
    let deltaY = current.y - dragStartMouse.y
    if !isDraggingBubble && hypot(deltaX, deltaY) < 3 { return }
    isDraggingBubble = true
    let visible = window.screen?.visibleFrame ?? NSScreen.main?.visibleFrame ?? dragStartFrame
    let x = min(max(visible.minX, dragStartFrame.minX + deltaX), visible.maxX - dragStartFrame.width)
    let y = min(max(visible.minY, dragStartFrame.minY + deltaY), visible.maxY - dragStartFrame.height)
    let origin = NSPoint(x: x, y: y)
    window.setFrameOrigin(origin)
    moveHandler?(origin)
    NSCursor.closedHand.set()
  }

  override func mouseUp(with event: NSEvent) {
    if isDraggingBubble {
      moveHandler?(window?.frame.origin ?? dragStartFrame.origin)
      isDraggingBubble = false
      NSCursor.openHand.set()
      return
    }
    NSCursor.arrow.set()
    if let action { NSApp.sendAction(action, to: target, from: self) }
  }

  private func hideHint() {
    hintTimer?.invalidate()
    hintTimer = nil
    hintWindow?.orderOut(nil)
    hintWindow = nil
  }

  private func showHint() {
    guard let window, !isHidden else { return }
    let anchor = window.convertToScreen(convert(bounds, to: nil))
    let visible = window.screen?.visibleFrame ?? anchor
    let size = NSSize(width: 172, height: 50)
    let x = max(visible.minX + 8, min(visible.maxX - size.width - 8, anchor.midX - size.width / 2))
    let y = anchor.maxY + size.height + 8 <= visible.maxY ? anchor.maxY + 8 : anchor.minY - size.height - 8
    let hint = NSPanel(contentRect: NSRect(x: x, y: y, width: size.width, height: size.height), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    hint.level = .popUpMenu
    hint.isOpaque = false
    hint.backgroundColor = .clear
    hint.hasShadow = false
    hint.ignoresMouseEvents = true
    let surface = NSView(frame: NSRect(origin: .zero, size: size))
    surface.wantsLayer = true
    surface.layer?.cornerRadius = 8
    surface.layer?.backgroundColor = NSColor.white.withAlphaComponent(0.97).cgColor
    surface.layer?.borderWidth = 1
    surface.layer?.borderColor = NSColor(calibratedWhite: 0.88, alpha: 1).cgColor
    let label = NSTextField(wrappingLabelWithString: "展开桌面阅读浮窗\n右键可退出")
    label.font = .systemFont(ofSize: 12)
    label.textColor = NSColor(calibratedRed: 0.2, green: 0.25, blue: 0.31, alpha: 1)
    label.frame = NSRect(x: 12, y: 8, width: 148, height: 34)
    surface.addSubview(label)
    hint.contentView = surface
    hint.orderFrontRegardless()
    hintWindow = hint
  }

  override func rightMouseDown(with event: NSEvent) {
    hideHint()
    let menu = NSMenu()
    let exitItem = NSMenuItem(title: "退出 Paperly 浮窗", action: #selector(exitCompanion), keyEquivalent: "")
    exitItem.target = self
    menu.addItem(exitItem)
    NSMenu.popUpContextMenu(menu, with: event, for: self)
  }

  @objc private func exitCompanion() {
    exitHandler?()
  }
}

@MainActor
struct ResizeEdges: OptionSet {
  let rawValue: Int
  static let left = ResizeEdges(rawValue: 1 << 0)
  static let right = ResizeEdges(rawValue: 1 << 1)
  static let bottom = ResizeEdges(rawValue: 1 << 2)
  static let top = ResizeEdges(rawValue: 1 << 3)
}

@MainActor
final class ResizeHandleView: NSView {
  let edges: ResizeEdges
  let minimumSize: NSSize
  let maximumSize: NSSize
  private var initialFrame = NSRect.zero
  private var initialMouse = NSPoint.zero
  private var cursorTrackingArea: NSTrackingArea?

  private var resizeCursor: NSCursor {
    edges.contains(.left) || edges.contains(.right) ? .resizeLeftRight : .resizeUpDown
  }

  init(frame: NSRect, edges: ResizeEdges, minimumSize: NSSize, maximumSize: NSSize) {
    self.edges = edges
    self.minimumSize = minimumSize
    self.maximumSize = maximumSize
    super.init(frame: frame)
  }

  required init?(coder: NSCoder) { nil }

  override func resetCursorRects() {
    addCursorRect(bounds, cursor: resizeCursor)
  }

  override func updateTrackingAreas() {
    if let cursorTrackingArea {
      removeTrackingArea(cursorTrackingArea)
    }
    let trackingArea = NSTrackingArea(
      rect: .zero,
      options: [.mouseEnteredAndExited, .cursorUpdate, .activeAlways, .inVisibleRect],
      owner: self,
      userInfo: nil
    )
    addTrackingArea(trackingArea)
    cursorTrackingArea = trackingArea
    super.updateTrackingAreas()
  }

  override func cursorUpdate(with event: NSEvent) {
    companionLog("resize-handle cursorUpdate edges=\(edges.rawValue) point=\(event.locationInWindow)")
    resizeCursor.set()
  }

  override func mouseEntered(with event: NSEvent) {
    companionLog("resize-handle mouseEntered edges=\(edges.rawValue) point=\(event.locationInWindow)")
    resizeCursor.set()
  }

  override func mouseExited(with event: NSEvent) {
    companionLog("resize-handle mouseExited edges=\(edges.rawValue)")
    // AppDelegate owns cursor reset for the enlarged edge hot zone. Resetting
    // here caused WebKit's rapidly alternating enter/exit events to erase the
    // resize cursor even while the pointer was still inside that hot zone.
  }

  override func mouseDown(with event: NSEvent) {
    guard let window else { return }
    companionLog("resize-handle mouseDown edges=\(edges.rawValue) frame=\(window.frame)")
    initialFrame = window.frame
    initialMouse = NSEvent.mouseLocation
  }

  override func mouseDragged(with event: NSEvent) {
    guard let window else { return }
    let current = NSEvent.mouseLocation
    let deltaX = current.x - initialMouse.x
    let deltaY = current.y - initialMouse.y
    var next = initialFrame

    if edges.contains(.left) {
      next.size.width = min(maximumSize.width, max(minimumSize.width, initialFrame.width - deltaX))
      next.origin.x = initialFrame.maxX - next.width
    } else if edges.contains(.right) {
      next.size.width = min(maximumSize.width, max(minimumSize.width, initialFrame.width + deltaX))
    }
    if edges.contains(.bottom) {
      next.size.height = min(maximumSize.height, max(minimumSize.height, initialFrame.height - deltaY))
      next.origin.y = initialFrame.maxY - next.height
    } else if edges.contains(.top) {
      next.size.height = min(maximumSize.height, max(minimumSize.height, initialFrame.height + deltaY))
    }
    window.setFrame(next, display: true)
  }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, NSWindowDelegate {
  private let lastReaderURLKey = "paperly.lastReaderURL"
  private let lastSiteURLKey = "paperly.lastSiteURL"
  private let bubbleOriginKey = "paperly.bubbleOrigin"
  private let expandedSize = NSSize(width: 460, height: 640)
  private let bubbleSize = NSSize(width: 42, height: 42)
  private let minimumExpandedSize = NSSize(width: 340, height: 440)
  private let maximumExpandedSize = NSSize(width: 840, height: 920)
  private var panel: NSPanel?
  private var webView: WKWebView?
  private var bubbleButton: ReaderBubbleButton?
  private var resizeHandles: [ResizeHandleView] = []
  private var mouseMoveMonitor: Any?
  private var cursorKeepAliveTimer: Timer?
  private var contentCursorTimer: Timer?
  private var contentCursor: NSCursor?
  private var lastCursorZone = ""
  private var isBubble = false
  private var interactionGeneration = 0
  private var hasReaderContent = false
  private var terminationPending = false
  private var lastExpandedSize = NSSize(width: 460, height: 640)
  private var magnificationAmount = 0.0
  private var magnificationInProgress = false
  private var bubbleOrigin = NSPoint.zero
  private var receivedLaunchAnchor = false

  private func readerBookIcon() -> NSImage {
    // Match Lucide BookOpen's 24-unit paths and two-unit outline everywhere.
    let image = NSImage(size: NSSize(width: 16, height: 16), flipped: true) { _ in
      let transform = NSAffineTransform()
      transform.scale(by: 16.0 / 24.0)
      transform.concat()
      let outline = NSBezierPath()
      outline.lineWidth = 2
      outline.lineCapStyle = .round
      outline.lineJoinStyle = .round
      outline.move(to: NSPoint(x: 12, y: 7))
      outline.line(to: NSPoint(x: 12, y: 21))
      outline.move(to: NSPoint(x: 3, y: 18))
      outline.curve(to: NSPoint(x: 2, y: 17), controlPoint1: NSPoint(x: 2.45, y: 18), controlPoint2: NSPoint(x: 2, y: 17.55))
      outline.line(to: NSPoint(x: 2, y: 4))
      outline.curve(to: NSPoint(x: 3, y: 3), controlPoint1: NSPoint(x: 2, y: 3.45), controlPoint2: NSPoint(x: 2.45, y: 3))
      outline.line(to: NSPoint(x: 8, y: 3))
      outline.curve(to: NSPoint(x: 12, y: 7), controlPoint1: NSPoint(x: 10.21, y: 3), controlPoint2: NSPoint(x: 12, y: 4.79))
      outline.curve(to: NSPoint(x: 16, y: 3), controlPoint1: NSPoint(x: 12, y: 4.79), controlPoint2: NSPoint(x: 13.79, y: 3))
      outline.line(to: NSPoint(x: 21, y: 3))
      outline.curve(to: NSPoint(x: 22, y: 4), controlPoint1: NSPoint(x: 21.55, y: 3), controlPoint2: NSPoint(x: 22, y: 3.45))
      outline.line(to: NSPoint(x: 22, y: 17))
      outline.curve(to: NSPoint(x: 21, y: 18), controlPoint1: NSPoint(x: 22, y: 17.55), controlPoint2: NSPoint(x: 21.55, y: 18))
      outline.line(to: NSPoint(x: 15, y: 18))
      outline.curve(to: NSPoint(x: 12, y: 21), controlPoint1: NSPoint(x: 13.34, y: 18), controlPoint2: NSPoint(x: 12, y: 19.34))
      outline.curve(to: NSPoint(x: 9, y: 18), controlPoint1: NSPoint(x: 12, y: 19.34), controlPoint2: NSPoint(x: 10.66, y: 18))
      outline.close()
      NSColor.white.setStroke()
      outline.stroke()
      return true
    }
    image.accessibilityDescription = "展开 Paperly 阅读浮窗"
    return image
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    // Accessory apps have no default Edit menu; provide standard responder
    // actions so selected PDF text supports Command-C in WKWebView.
    let mainMenu = NSMenu()
    let editItem = NSMenuItem()
    let editMenu = NSMenu(title: "Edit")
    editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
    editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
    editItem.submenu = editMenu
    mainMenu.addItem(editItem)
    NSApp.mainMenu = mainMenu
    let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "unknown"
    let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "unknown"
    companionLog("application launch version=\(version) build=\(build) default=expanded pid=\(ProcessInfo.processInfo.processIdentifier) executable=\(Bundle.main.executablePath ?? "unknown")")
    let configuration = WKWebViewConfiguration()
    configuration.userContentController.add(self, name: "paperlyNative")
    configuration.userContentController.addUserScript(WKUserScript(source: """
      (() => {
        const log = (event, values = {}) => window.webkit.messageHandlers.paperlyNative.postMessage({type:'diagnostic', event, ...values});
        for (const name of ['focus', 'blur', 'pageshow', 'DOMContentLoaded']) {
          window.addEventListener(name, () => log(name, {path:location.pathname, focus:document.hasFocus(), ready:document.readyState}));
        }
        for (const name of ['gesturestart', 'gesturechange', 'gestureend']) {
          window.addEventListener(name, e => log('raw-' + name, {scale:e.scale, x:e.clientX, y:e.clientY}), {capture:true, passive:true});
        }
        window.addEventListener('wheel', e => { if(e.ctrlKey) log('raw-ctrl-wheel', {delta:e.deltaY}); }, {capture:true, passive:true});
        window.addEventListener('error', e => log('javascript-error', {message:e.message, line:e.lineno}));
        window.addEventListener('unhandledrejection', e => log('unhandled-rejection', {message:String(e.reason)}));
        if (location.pathname.startsWith('/floating-reader')) {
          let previousStatus;
          let stopping = false;
          let pending = Promise.resolve();
          const heartbeat = () => {
            if (stopping) return;
            pending = pending.catch(() => {}).then(() => {
              if (stopping) return;
              return fetch('/api/companion/status', {method:'POST', credentials:'same-origin'}).then(response => {
            if (response.status !== previousStatus) log('companion-presence', {status:response.status});
            previousStatus = response.status;
              });
            }).catch(() => {});
          };
          window.addEventListener('DOMContentLoaded', heartbeat, {once:true});
          const timer = window.setInterval(heartbeat, 2000);
          window.__paperlyCompanionOffline = async () => {
            stopping = true;
            window.clearInterval(timer);
            await pending;
            const response = await fetch('/api/companion/status?active=0', {method:'POST', credentials:'same-origin', keepalive:true});
            log('companion-offline', {status:response.status});
          };
        }
        log('document-start', {path:location.pathname});
      })();
      """, injectionTime: .atDocumentStart, forMainFrameOnly: true))

    let webView = WKWebView(frame: .zero, configuration: configuration)
    webView.navigationDelegate = self
    // ReaderPanel forwards magnify events to PDF zoom before WebKit handles them.
    webView.allowsMagnification = false
    webView.setValue(false, forKey: "drawsBackground")
    webView.underPageBackgroundColor = .clear
    webView.wantsLayer = true
    webView.layer?.cornerRadius = 20
    webView.layer?.masksToBounds = true
    let container = NSView(frame: NSRect(origin: .zero, size: expandedSize))
    container.wantsLayer = true
    container.layer?.backgroundColor = NSColor.clear.cgColor
    webView.frame = container.bounds
    webView.autoresizingMask = [.width, .height]
    container.addSubview(webView)

    let edge: CGFloat = 16
    let corner: CGFloat = 16
    let handleSpecs: [(NSRect, ResizeEdges, NSView.AutoresizingMask)] = [
      (NSRect(x: 0, y: corner, width: edge, height: expandedSize.height - corner * 2), [.left], [.height]),
      (NSRect(x: expandedSize.width - edge, y: corner, width: edge, height: expandedSize.height - corner * 2), [.right], [.minXMargin, .height]),
      (NSRect(x: corner, y: 0, width: expandedSize.width - corner * 2, height: edge), [.bottom], [.width]),
      (NSRect(x: corner, y: expandedSize.height - edge, width: expandedSize.width - corner * 2, height: edge), [.top], [.minYMargin, .width]),
      (NSRect(x: 0, y: 0, width: corner, height: corner), [.left, .bottom], []),
      (NSRect(x: expandedSize.width - corner, y: 0, width: corner, height: corner), [.right, .bottom], [.minXMargin]),
      (NSRect(x: 0, y: expandedSize.height - corner, width: corner, height: corner), [.left, .top], [.minYMargin]),
      (NSRect(x: expandedSize.width - corner, y: expandedSize.height - corner, width: corner, height: corner), [.right, .top], [.minXMargin, .minYMargin]),
    ]
    let resizeHandles = handleSpecs.map { frame, edges, mask in
      let handle = ResizeHandleView(frame: frame, edges: edges, minimumSize: minimumExpandedSize, maximumSize: maximumExpandedSize)
      handle.autoresizingMask = mask
      container.addSubview(handle)
      return handle
    }

    let bubbleButton = ReaderBubbleButton(frame: container.bounds)
    bubbleButton.autoresizingMask = [.width, .height]
    bubbleButton.isBordered = false
    bubbleButton.image = readerBookIcon()
    bubbleButton.imagePosition = .imageOnly
    bubbleButton.contentTintColor = .white
    bubbleButton.wantsLayer = true
    bubbleButton.layer?.backgroundColor = NSColor(calibratedRed: 0.49, green: 0.21, blue: 0.96, alpha: 1).cgColor
    bubbleButton.layer?.cornerRadius = bubbleSize.width / 2
    bubbleButton.layer?.masksToBounds = true
    bubbleButton.setAccessibilityHelp("展开 Paperly 阅读浮窗；右键可退出")
    bubbleButton.target = self
    bubbleButton.action = #selector(restoreFromBubble)
    bubbleButton.exitHandler = { companionLog("exit-request source=bubble-menu"); NSApp.terminate(nil) }
    bubbleButton.moveHandler = { [weak self] origin in self?.rememberBubbleOrigin(origin) }
    bubbleButton.isHidden = true
    container.addSubview(bubbleButton)

    let panel = ReaderPanel(
      contentRect: NSRect(origin: .zero, size: expandedSize),
      styleMask: [.borderless],
      backing: .buffered,
      defer: false
    )
    panel.level = .floating
    panel.isOpaque = false
    panel.backgroundColor = .clear
    // The default NSPanel shadow is much heavier than the reader needs. The web
    // surface supplies its own subtle border/shadow instead.
    panel.hasShadow = false
    panel.hidesOnDeactivate = false
    panel.acceptsMouseMovedEvents = true
    panel.becomesKeyOnlyIfNeeded = false
    panel.isMovableByWindowBackground = true
    panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
    panel.delegate = self
    panel.contentView = container
    if !receivedLaunchAnchor { bubbleOrigin = restoredBubbleOrigin() }
    panel.setFrame(expandedFrame(around: bubbleOrigin, size: expandedSize), display: true)
    panel.orderFrontRegardless()
    self.panel = panel
    self.webView = webView
    self.bubbleButton = bubbleButton
    self.resizeHandles = resizeHandles
    panel.titleDragEnabled = { [weak self] in self?.isBubble == false }
    panel.magnifyHandler = { [weak self, weak webView] event in
      guard let self, let webView, !self.isBubble else { return }
      self.handleMagnification(event, in: webView)
    }
    mouseMoveMonitor = NSEvent.addLocalMonitorForEvents(matching: .mouseMoved) { [weak self, weak panel] event in
      guard let self, let panel, !self.isBubble, event.window === panel,
            NSRect(origin: .zero, size: panel.frame.size).contains(event.locationInWindow) else { return event }
      let point = event.locationInWindow
      let threshold: CGFloat = 16
      let horizontal = point.x <= threshold || point.x >= panel.frame.width - threshold
      let vertical = point.y <= threshold || point.y >= panel.frame.height - threshold
      let titleDrag = panel.isTitleDragPoint(point)
      let zone = horizontal ? "horizontal" : vertical ? "vertical" : titleDrag ? "title" : "content"
      if zone != self.lastCursorZone {
        self.lastCursorZone = zone
        companionLog("mouse-zone \(zone) point=\(point) size=\(panel.frame.size)")
      }
      let cursor: NSCursor? = horizontal ? .resizeLeftRight : vertical ? .resizeUpDown : titleDrag ? .openHand : nil
      if let cursor {
        self.keepCursorVisible(cursor, zone: zone)
      } else {
        self.stopKeepingCursorVisible()
      }
      return event
    }

    guard let url = launchURL() else {
      companionLog("startup welcome expanded=true")
      // A newly installed app must visibly open even before a website session
      // has been supplied. The next protocol command replaces this welcome.
      webView.loadHTMLString("""
        <html><meta name="viewport" content="width=device-width, initial-scale=1"><body style="font:15px -apple-system;padding:28px;color:#334155;background:white;border-radius:20px">
        <h2>Paperly Desktop Reader</h2><p>桌面阅读工具已打开。</p>
        <p>请回到 Paperly 网页，点击书本图标继续阅读。</p>
        <button onclick="window.webkit.messageHandlers.paperlyNative.postMessage({type:'minimize'})">收起为浮球</button>
        </body></html>
        """, baseURL: nil)
      resize(to: lastExpandedSize)
      panel.orderFrontRegardless()
      return
    }
    hasReaderContent = true
    companionLog("startup reader expanded=true host=\(url.host ?? "unknown")")
    webView.load(URLRequest(url: url))
    resize(to: lastExpandedSize)
    panel.orderFrontRegardless()
  }

  func application(_ application: NSApplication, open urls: [URL]) {
    if urls.contains(where: { $0.scheme == "paperly" && $0.host == "minimize" }) {
      resize(to: bubbleSize)
      return
    }
    guard let commandURL = urls.first(where: { $0.scheme == "paperly" && $0.host == "open" }),
          let destination = readerURL(from: commandURL) else { return }
    applyLaunchAnchor(from: commandURL)
    openReader(destination)
  }

  func application(
    _ application: NSApplication,
    continue userActivity: NSUserActivity,
    restorationHandler: @escaping ([NSUserActivityRestoring]) -> Void
  ) -> Bool {
    guard userActivity.activityType == NSUserActivityTypeBrowsingWeb,
          let link = userActivity.webpageURL,
          let destination = universalReaderURL(from: link) else { return false }
    openReader(destination)
    return true
  }

  private func openReader(_ destination: URL) {
    companionLog("open-reader expanded=true host=\(destination.host ?? "unknown") previousMinimized=\(isBubble)")
    rememberSiteURL(from: destination)
    hasReaderContent = true
    // Reuse the mounted reader only when it belongs to the same deployment.
    // Comparing the path alone lets a reader restored from localhost consume a
    // production open command without navigating, so "Continue on web" then
    // inherits localhost from window.location.origin.
    if let current = webView?.url,
       current.scheme == destination.scheme,
       current.host == destination.host,
       current.port == destination.port,
       current.path == destination.path {
      let encoded = javascriptString(destination.absoluteString)
      webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('paperly-native-open',{detail:{url:\(encoded)}}))")
    } else {
      webView?.load(URLRequest(url: destination))
    }
    resize(to: lastExpandedSize)
    panel?.orderFrontRegardless()
  }

  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    guard !terminationPending else { return .terminateLater }
    guard let webView else { return .terminateNow }
    terminationPending = true
    let startedAt = Date()
    companionLog("quit-offline start")
    // Keep the process alive while WebKit drains the last heartbeat and sends
    // offline. Terminating immediately after evaluateJavaScript drops the request.
    let finish: @MainActor @Sendable (String) -> Void = { [weak self] outcome in
      guard let self, self.terminationPending else { return }
      companionLog("quit-offline outcome=\(outcome) elapsedMs=\(Int(Date().timeIntervalSince(startedAt) * 1000))")
      self.terminationPending = false
      NSApp.reply(toApplicationShouldTerminate: true)
    }
    Task { @MainActor in
      do {
        _ = try await webView.callAsyncJavaScript("await window.__paperlyCompanionOffline?.()", arguments: [:], in: nil, contentWorld: .page)
        finish("completed")
      } catch {
        finish("javascript-error")
      }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { finish("timeout") }
    return .terminateLater
  }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
    companionLog("application-reopen expanded=true")
    resize(to: lastExpandedSize)
    panel?.orderFrontRegardless()
    return true
  }

  func applicationWillTerminate(_ notification: Notification) {
    companionLog("application-will-terminate")
    if let mouseMoveMonitor {
      NSEvent.removeMonitor(mouseMoveMonitor)
    }
    stopKeepingCursorVisible()
    stopKeepingContentCursor()
  }

  func windowDidResize(_ notification: Notification) {
    guard let panel, !isBubble else { return }
    lastExpandedSize = panel.frame.size
  }

  func windowDidBecomeKey(_ notification: Notification) {
    companionLog("window-key active=\(NSApp.isActive) canBecomeKey=\(panel?.canBecomeKey ?? false)")
    resizeHandles.forEach { panel?.invalidateCursorRects(for: $0) }
  }

  func windowDidResignKey(_ notification: Notification) {
    companionLog("window-resign-key active=\(NSApp.isActive)")
    guard isBubble else { return }
    // The browser becomes key after the outside click which collapses the
    // reader. Reassert the bubble's window order after that activation change;
    // otherwise the correctly minimized panel sits behind the browser and only
    // appears to return when the desktop is revealed.
    DispatchQueue.main.async { [weak self] in
      guard let self, self.isBubble, let panel = self.panel else { return }
      panel.level = .floating
      panel.orderFrontRegardless()
      companionLog("bubble-order-front after-resign")
    }
  }

  private func handleMagnification(_ event: NSEvent, in webView: WKWebView) {
    let location = webView.convert(event.locationInWindow, from: nil)
    let phase: String
    if event.phase.contains(.began) || !magnificationInProgress {
      magnificationAmount = event.magnification
      magnificationInProgress = true
      phase = "began"
    } else if event.phase.contains(.ended) || event.phase.contains(.cancelled) {
      magnificationAmount += event.magnification
      magnificationInProgress = false
      phase = "ended"
    } else {
      magnificationAmount += event.magnification
      phase = "changed"
    }
    let y = webView.isFlipped ? location.y : webView.bounds.height - location.y
    webView.evaluateJavaScript("window.dispatchEvent(new CustomEvent('paperly-native-magnify',{detail:{phase:'\(phase)',magnification:\(magnificationAmount),x:\(location.x),y:\(y)}}))") { result, error in
      companionLog("magnify-dispatch phase=\(phase) result=\(String(describing: result)) error=\(error?.localizedDescription ?? "none")")
    }
  }

  private func keepCursorVisible(_ cursor: NSCursor, zone: String) {
    cursor.set()
    guard cursorKeepAliveTimer == nil else { return }
    companionLog("cursor-keepalive start zone=\(zone)")
    cursorKeepAliveTimer = Timer.scheduledTimer(withTimeInterval: 0.025, repeats: true) { [weak self] timer in
      Task { @MainActor in
        guard let self, let panel = self.panel, !self.isBubble else {
          timer.invalidate()
          self?.cursorKeepAliveTimer = nil
          return
        }
        let mouse = NSEvent.mouseLocation
        guard panel.frame.insetBy(dx: -2, dy: -2).contains(mouse) else {
          self.stopKeepingCursorVisible()
          return
        }
        let point = panel.convertPoint(fromScreen: mouse)
        let threshold: CGFloat = 16
        let horizontal = point.x <= threshold || point.x >= panel.frame.width - threshold
        let vertical = point.y <= threshold || point.y >= panel.frame.height - threshold
        guard horizontal || vertical else {
          self.stopKeepingCursorVisible()
          return
        }
        (horizontal ? NSCursor.resizeLeftRight : NSCursor.resizeUpDown).set()
      }
    }
  }

  private func stopKeepingCursorVisible() {
    guard cursorKeepAliveTimer != nil else { return }
    companionLog("cursor-keepalive stop")
    cursorKeepAliveTimer?.invalidate()
    cursorKeepAliveTimer = nil
    NSCursor.arrow.set()
  }

  private func keepContentCursorVisible(_ cursor: NSCursor, name: String) {
    stopKeepingContentCursor(reset: false)
    contentCursor = cursor
    cursor.set()
    companionLog("content-cursor start name=\(name)")
    contentCursorTimer = Timer.scheduledTimer(withTimeInterval: 0.025, repeats: true) { [weak self] timer in
      Task { @MainActor in
        guard let self, let panel = self.panel, !self.isBubble else {
          timer.invalidate()
          self?.contentCursorTimer = nil
          return
        }
        let mouse = NSEvent.mouseLocation
        guard panel.frame.contains(mouse) else {
          self.stopKeepingContentCursor()
          return
        }
        self.contentCursor?.set()
      }
    }
  }

  private func stopKeepingContentCursor(reset: Bool = true) {
    guard contentCursorTimer != nil else {
      if reset { NSCursor.arrow.set() }
      return
    }
    companionLog("content-cursor stop")
    contentCursorTimer?.invalidate()
    contentCursorTimer = nil
    contentCursor = nil
    if reset { NSCursor.arrow.set() }
  }

  @objc private func restoreFromBubble() {
    guard hasReaderContent else {
      if let library = siteLibraryURL() {
        NSWorkspace.shared.open(library)
      }
      panel?.orderFrontRegardless()
      return
    }
    resize(to: lastExpandedSize)
    panel?.orderFrontRegardless()
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
    // Paperly is a menu-less accessory app whose only surface is an NSPanel.
    // macOS can report that there are no regular windows when a quarantined
    // build is launched through App Translocation. Keep the companion alive;
    // quitting remains an explicit action in the bubble's context menu.
    companionLog("last-window-closed keep-alive")
    return false
  }

  func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
    guard message.name == "paperlyNative",
          let payload = message.body as? [String: Any],
          let type = payload["type"] as? String else { return }

    switch type {
    case "minimize":
      resize(to: bubbleSize)
    case "restore":
      resize(to: lastExpandedSize)
    case "open":
      if let value = payload["url"] as? String, let url = URL(string: value) {
        NSWorkspace.shared.open(url)
        resize(to: bubbleSize)
      }
    case "exit":
      companionLog("exit-request source=web")
      NSApp.terminate(nil)
    case "ready":
      syncWindowState()
    case "interactionStart":
      interactionGeneration += 1
      panel?.isMovableByWindowBackground = false
      companionLog("interaction-start generation=\(interactionGeneration)")
    case "interactionEnd":
      let generation = interactionGeneration
      companionLog("interaction-end generation=\(generation)")
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
        guard let self, self.interactionGeneration == generation else { return }
        self.panel?.isMovableByWindowBackground = true
      }
    case "cursor":
      switch payload["cursor"] as? String {
      case "marker-hover":
        keepContentCursorVisible(.openHand, name: "marker-hover")
      case "marker-drag":
        keepContentCursorVisible(.closedHand, name: "marker-drag")
      case "flag-hover":
        keepContentCursorVisible(.openHand, name: "flag-hover")
      default:
        stopKeepingContentCursor()
      }
    case "diagnostic":
      companionLog("web-diagnostic \(payload)")
    default:
      break
    }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    companionLog("navigation-finish path=\(webView.url?.path ?? "unknown") key=\(panel?.isKeyWindow ?? false)")
    if let url = webView.url, url.path.starts(with: "/floating-reader/") {
      hasReaderContent = true
      UserDefaults.standard.set(url.absoluteString, forKey: lastReaderURLKey)
      rememberSiteURL(from: url)
    }
    syncWindowState()
  }

  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    companionLog("navigation-failed code=\((error as NSError).code) domain=\((error as NSError).domain)")
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    companionLog("web-content-process-terminated; reloading reader")
    panel?.isMovableByWindowBackground = true
    stopKeepingContentCursor()
    webView.reload()
  }

  private func launchURL() -> URL? {
    let requested = CommandLine.arguments.dropFirst().first
    let stored = UserDefaults.standard.string(forKey: lastReaderURLKey)
    guard let raw = requested ?? stored,
          var components = URLComponents(string: raw),
          components.scheme == "http" || components.scheme == "https" else { return nil }
    var items = components.queryItems ?? []
    if !items.contains(where: { $0.name == "native" }) {
      items.append(URLQueryItem(name: "native", value: "1"))
    }
    components.queryItems = items
    return components.url
  }

  private func readerURL(from url: URL) -> URL? {
    guard url.scheme == "paperly",
          let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
          let raw = components.queryItems?.first(where: { $0.name == "url" })?.value,
          let destination = URL(string: raw),
          destination.scheme == "http" || destination.scheme == "https" else { return nil }
    return destination
  }

  private func universalReaderURL(from url: URL) -> URL? {
    guard url.scheme == "https",
          url.path == "/open/reader",
          var components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
    components.path = "/companion/bootstrap"
    return components.url
  }

  private func rememberSiteURL(from url: URL) {
    guard var components = URLComponents(url: url, resolvingAgainstBaseURL: false),
          components.scheme == "http" || components.scheme == "https",
          components.host != nil else { return }
    components.path = ""
    components.query = nil
    components.fragment = nil
    if let origin = components.url?.absoluteString {
      UserDefaults.standard.set(origin, forKey: lastSiteURLKey)
    }
  }

  private func siteLibraryURL() -> URL? {
    let saved = UserDefaults.standard.string(forKey: lastSiteURLKey)
    let configured = Bundle.main.object(forInfoDictionaryKey: "PaperlySiteURL") as? String
    guard let base = saved ?? configured,
          var components = URLComponents(string: base),
          components.scheme == "http" || components.scheme == "https" else { return nil }
    components.path = "/library"
    components.query = nil
    components.fragment = nil
    return components.url
  }

  private func javascriptString(_ value: String) -> String {
    guard let data = try? JSONSerialization.data(withJSONObject: [value]),
          let encoded = String(data: data, encoding: .utf8) else { return "\"\"" }
    return String(encoded.dropFirst().dropLast())
  }

  private func restoredBubbleOrigin() -> NSPoint {
    let visible = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    let saved = UserDefaults.standard.dictionary(forKey: bubbleOriginKey)
    let x = (saved?["x"] as? NSNumber)?.doubleValue ?? visible.maxX - bubbleSize.width - 24
    let y = (saved?["y"] as? NSNumber)?.doubleValue ?? visible.minY + 24
    return constrainedBubbleOrigin(NSPoint(x: x, y: y), useFullFrame: true)
  }

  private func constrainedBubbleOrigin(_ origin: NSPoint, useFullFrame: Bool = false) -> NSPoint {
    let screen = NSScreen.screens.first(where: { $0.frame.contains(origin) }) ?? NSScreen.main
    let bounds = useFullFrame
      ? screen?.frame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
      : screen?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    return NSPoint(
      x: min(max(bounds.minX, origin.x), bounds.maxX - bubbleSize.width),
      y: min(max(bounds.minY, origin.y), bounds.maxY - bubbleSize.height)
    )
  }

  private func rememberBubbleOrigin(_ origin: NSPoint, useFullFrame: Bool = false) {
    bubbleOrigin = constrainedBubbleOrigin(origin, useFullFrame: useFullFrame)
    UserDefaults.standard.set(["x": bubbleOrigin.x, "y": bubbleOrigin.y], forKey: bubbleOriginKey)
  }

  private func expandedFrame(around origin: NSPoint, size: NSSize) -> NSRect {
    let center = NSPoint(x: origin.x + bubbleSize.width / 2, y: origin.y + bubbleSize.height / 2)
    let screen = NSScreen.screens.first(where: { $0.frame.contains(center) }) ?? NSScreen.main
    let fullFrame = screen?.frame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    // A browser launcher can legitimately sit below visibleFrame when the Dock
    // is present. Preserve that exact anchor; dragged positions inside the
    // normal work area continue to respect visibleFrame.
    let bounds = screen?.visibleFrame.contains(center) == true ? screen!.visibleFrame : fullFrame
    let proposedX = center.x <= bounds.midX ? origin.x : origin.x + bubbleSize.width - size.width
    let proposedY = center.y <= bounds.midY ? origin.y : origin.y + bubbleSize.height - size.height
    return NSRect(
      x: min(max(bounds.minX, proposedX), bounds.maxX - size.width),
      y: min(max(bounds.minY, proposedY), bounds.maxY - size.height),
      width: size.width,
      height: size.height
    )
  }

  private func applyLaunchAnchor(from url: URL) {
    guard let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
          let xText = components.queryItems?.first(where: { $0.name == "anchorX" })?.value,
          let yText = components.queryItems?.first(where: { $0.name == "anchorY" })?.value,
          let x = Double(xText), let yFromTop = Double(yText) else { return }
    let primaryTop = NSScreen.screens.map(\.frame.maxY).max() ?? NSScreen.main?.frame.maxY ?? 900
    let origin = NSPoint(x: x - bubbleSize.width / 2, y: primaryTop - yFromTop - bubbleSize.height / 2)
    receivedLaunchAnchor = true
    rememberBubbleOrigin(origin, useFullFrame: true)
    companionLog("launch-anchor browser=(\(x),\(yFromTop)) cocoa-origin=\(bubbleOrigin)")
    if isBubble { panel?.setFrameOrigin(bubbleOrigin) }
  }

  private func resize(to size: NSSize) {
    guard let panel else { return }
    let wasBubble = isBubble
    let minimizing = size == bubbleSize
    if minimizing && !isBubble {
      lastExpandedSize = panel.frame.size
      // Cocoa's origin is bottom-left. Keep the bubble's right and bottom
      // edges aligned with the reader's current frame, including after a
      // title drag or resize, rather than reusing an older saved position.
      rememberBubbleOrigin(NSPoint(
        x: panel.frame.maxX - bubbleSize.width,
        y: panel.frame.minY
      ), useFullFrame: true)
    }
    isBubble = minimizing
    if minimizing {
      stopKeepingCursorVisible()
      stopKeepingContentCursor()
    }
    if minimizing {
      panel.styleMask.remove(.resizable)
      panel.minSize = bubbleSize
      panel.maxSize = bubbleSize
    } else {
      panel.minSize = minimumExpandedSize
      panel.maxSize = maximumExpandedSize
      panel.styleMask.insert(.resizable)
    }
    let frame = panel.frame
    if !minimizing && wasBubble { rememberBubbleOrigin(frame.origin) }
    let next: NSRect
    if minimizing {
      next = NSRect(origin: bubbleOrigin, size: bubbleSize)
    } else if wasBubble {
      next = expandedFrame(around: bubbleOrigin, size: size)
    } else {
      next = NSRect(x: frame.maxX - size.width, y: frame.minY, width: size.width, height: size.height)
    }
    panel.setFrame(next, display: true, animate: false)
    if minimizing { panel.orderFrontRegardless() }
    webView?.isHidden = isBubble
    bubbleButton?.isHidden = !isBubble
    resizeHandles.forEach { $0.isHidden = isBubble }
    if !minimizing {
      NSApp.activate(ignoringOtherApps: true)
      panel.makeKeyAndOrderFront(nil)
      panel.makeFirstResponder(webView)
      resizeHandles.forEach { panel.invalidateCursorRects(for: $0) }
    }
    companionLog("window-state minimized=\(isBubble) key=\(panel.isKeyWindow) active=\(NSApp.isActive) canBecomeKey=\(panel.canBecomeKey)")
    webView?.layer?.cornerRadius = 20
    if let webView {
      panel.invalidateCursorRects(for: webView)
    }
    syncWindowState()
  }

  private func syncWindowState() {
    let minimized = isBubble ? "true" : "false"
    webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('paperly-native-window-state',{detail:{minimized:\(minimized)}}))")
  }
}

MainActor.assumeIsolated {
  let application = NSApplication.shared
  application.setActivationPolicy(.accessory)
  let delegate = AppDelegate()
  application.delegate = delegate
  withExtendedLifetime(delegate) {
    application.run()
  }
}
