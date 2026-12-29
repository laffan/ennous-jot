import Foundation

// iOS has no file watcher, but iCloud's files are indexed: a metadata query
// over the library's folder hears of everything in it, including what
// arrives from another device while the app is open.
final class CloudUpdates: NSObject {
    var changed: () -> Void = {}
    private var query: NSMetadataQuery?
    private var path = ""
    private var pending: DispatchWorkItem?

    func watch(_ newPath: String) {
        guard newPath != path else { return }
        path = newPath
        stop()
        let query = NSMetadataQuery()
        query.searchScopes = [NSMetadataQueryUbiquitousDocumentsScope]
        // iCloud's index may spell the path /private/var or /var.
        let tail = path.components(separatedBy: "/Mobile Documents/").last ?? path
        query.predicate = NSPredicate(format: "%K CONTAINS %@", NSMetadataItemPathKey, "/" + tail + "/")
        query.notificationBatchingInterval = 1
        for name in [Notification.Name.NSMetadataQueryDidFinishGathering, .NSMetadataQueryDidUpdate] {
            NotificationCenter.default.addObserver(self, selector: #selector(heard), name: name, object: query)
        }
        self.query = query
        query.start()
    }

    private func stop() {
        guard let query = query else { return }
        NotificationCenter.default.removeObserver(self, name: nil, object: query)
        query.stop()
        self.query = nil
    }

    @objc private func heard() {
        pending?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.changed() }
        pending = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3, execute: work)
    }
}
