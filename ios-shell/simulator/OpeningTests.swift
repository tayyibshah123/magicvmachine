import XCTest

@MainActor
final class OpeningTests: XCTestCase {
    private let app = XCUIApplication()
    private struct Message: Decodable {
        var step: String?
        var reason: String?
        var from: [Double]?
        var to: [Double]?
        var xp: Int?
        var choices: Int?
        var offer: [String]?
        var turn: Int?
        var hp: Double?
    }

    func testTactician() throws { try play("tactician") }
    func testArcanist() throws { try play("arcanist") }
    func testBloodStalker() throws { try play("bloodstalker") }
    func testAnnihilator() throws { try play("annihilator") }
    func testSentinel() throws { try play("sentinel") }
    func testSummoner() throws { try play("summoner") }
    func testReopenTactician() throws { try play("tactician", goal: "reopened") }
    func testReopenArcanist() throws { try play("arcanist", goal: "reopened") }
    func testReopenBloodStalker() throws { try play("bloodstalker", goal: "reopened") }
    func testReopenAnnihilator() throws { try play("annihilator", goal: "reopened") }
    func testReopenSentinel() throws { try play("sentinel", goal: "reopened") }
    func testReopenSummoner() throws { try play("summoner", goal: "reopened") }
    func testBossFixture() throws { try play("tactician", goal: "fixture") }
    func testClaimAfterUpdate() throws {
        try play("tactician", goal: "claim")
        if #available(iOS 27.0, *) { return }
        try play("tactician", goal: "restored")
        try play("tactician", goal: "restored")
    }
    func testFirstRestore() throws { try play("tactician", goal: "restored") }
    func testSecondRestore() throws { try play("tactician", goal: "restored") }

    private func finishLaunch() {
        if #available(iOS 27.0, *) {
            // Leave WebKit idle before the host ends this test session.
            // Invoking terminate while XCTest owns the hosted 27 simulator
            // can block CoreSimulator. A separate session proves cold boot.
            XCUIDevice.shared.press(.home)
            XCTAssertTrue(app.wait(for: .runningBackground, timeout: 30) ||
                          app.state == .runningBackgroundSuspended || app.state == .notRunning)
        } else {
            app.terminate()
        }
    }

    private func play(_ classID: String, goal: String = "opening") throws {
        continueAfterFailure = false
        let url = try XCTUnwrap(Bundle(for: OpeningTests.self).url(forResource: "probe", withExtension: "js"))
        let script = try String(contentsOf: url, encoding: .utf8)
            .replacingOccurrences(of: "__CLASS__", with: classID)
            .replacingOccurrences(of: "__GOAL__", with: goal)
        app.launchEnvironment = ["MVM_SIMULATOR_PROBE": script]
        if #available(iOS 27.0, *), ["reopened", "claim", "restored"].contains(goal) {
            XCTAssertTrue(app.wait(for: .notRunning, timeout: 60), "App was still running before cold start")
            print("MVM_COLD_START \(classID) \(goal)")
        }
        app.launch()
        let status = app.staticTexts.matching(identifier: "mvm-state").firstMatch
        XCTAssertTrue(status.waitForExistence(timeout: 60), "Missing simulator observation channel")
        let origin = app.coordinate(withNormalizedOffset: .zero)
        let screen = app.frame.size
        var seen = Set<String>()
        let deadline = Date().addingTimeInterval(900)
        var idleLimit = Date().addingTimeInterval(180)
        var milestones = Set<String>()
        var previousStep: String?
        func coordinate(_ points: [Double]) -> XCUICoordinate {
            XCTAssertEqual(points.count, 2)
            XCTAssertTrue(points.allSatisfy { $0 > 0 && $0 < 1 })
            return origin.withOffset(CGVector(dx: points[0] * screen.width, dy: points[1] * screen.height))
        }
        func capture(_ name: String) {
            let shot = XCTAttachment(data: XCUIScreen.main.screenshot().pngRepresentation,
                                     uniformTypeIdentifier: "public.png")
            shot.name = name
            shot.lifetime = .keepAlways
            add(shot)
        }
        while Date() < deadline {
            Thread.sleep(forTimeInterval: 0.25)
            let message = try JSONDecoder().decode(Message.self, from: Data(status.label.utf8))
            guard let step = message.step else {
                if Date() >= idleLimit { break }
                continue
            }
            if previousStep != step {
                print("MVM_CURRENT_STEP \(classID) \(goal) \(step)")
                fflush(stdout)
                previousStep = step
            }
            // Slow hosted phones may take a minute per gesture. Only new
            // milestones buy more time. A spinner or repeated tap cannot.
            if message.from != nil || step == "reward" || step == "complete" {
                let milestone = "\(step) \(message.turn ?? 0) \(message.hp ?? 0)"
                if milestones.insert(milestone).inserted {
                    idleLimit = Date().addingTimeInterval(180)
                }
            }
            // A slow gesture may already have advanced to the next step.
            // Check for new progress before declaring the app unresponsive.
            if Date() >= idleLimit { break }
            if step == "error" { XCTFail(message.reason ?? "Unknown game error"); return }
            if step == "reward" || step == "complete" {
                XCTAssertEqual(step, ["opening", "reopened", "fixture"].contains(goal) ? "reward" : "complete")
                XCTAssertEqual(message.xp, ["opening", "reopened"].contains(goal) ? 100 : 200)
                if step == "reward" {
                    XCTAssertGreaterThan(message.choices ?? 0, 0)
                    let offer = try XCTUnwrap(message.offer)
                    XCTAssertEqual(offer.count, (message.choices ?? 0) + 1)
                    // Allow the app's existing card transition to settle.
                    Thread.sleep(forTimeInterval: 4)
                    if goal == "reopened" {
                        capture("reopened-\(classID)")
                        finishLaunch()
                        return
                    }
                    print("MVM_CAPTURE_REWARD")
                    fflush(stdout)
                    capture("reward-\(classID)-\(goal)")
                    Thread.sleep(forTimeInterval: 2)
                    XCTAssertTrue(Set(["learn", "wrong-target", "retry-lock", "defend", "tutorial-end-turn", "drone", "confirm"]).isSubset(of: seen))
                    if goal == "fixture" {
                        XCTAssertTrue(seen.contains("boss-attack"), "Missing finishing attack on the Sector 1 boss")
                    }
                    if goal == "opening" {
                        XCTAssertTrue(seen.contains("attack") && seen.contains("map"))
                        if #available(iOS 27.0, *) {
                            finishLaunch()
                            return
                        }
                        // A cold relaunch must resume the actual offer.
                        finishLaunch()
                        app.launchEnvironment["MVM_SIMULATOR_PROBE"] = script.replacingOccurrences(of: "const goal = 'opening'", with: "const goal = 'reopened'")
                        app.launch()
                        XCTAssertTrue(status.waitForExistence(timeout: 60))
                        let until = Date().addingTimeInterval(70)
                        while Date() < until {
                            let resumed = try JSONDecoder().decode(Message.self, from: Data(status.label.utf8))
                            if resumed.step == "error" { XCTFail(resumed.reason ?? "Resume failed"); return }
                            if resumed.step == "reward" {
                                XCTAssertEqual(resumed.xp, 100)
                                XCTAssertEqual(resumed.choices, message.choices)
                                XCTAssertEqual(resumed.offer, message.offer)
                                // Record a settled card view without the final combat effects.
                                Thread.sleep(forTimeInterval: 4)
                                capture("reopened-\(classID)")
                                finishLaunch()
                                return
                            }
                            Thread.sleep(forTimeInterval: 0.3)
                        }
                        XCTFail("First reward did not reopen")
                    }
                } else if goal == "claim" {
                    XCTAssertTrue(seen.contains("claim"))
                }
                finishLaunch()
                return
            }
            guard let points = message.from else { continue }
            if seen.insert(step).inserted, classID == "tactician", goal == "opening",
               ["wrong-target", "defend", "confirm", "map", "attack"].contains(step) {
                capture("checkpoint-\(step)")
            }
            let source = coordinate(points)
            if let target = message.to {
                source.press(forDuration: 0.08, thenDragTo: coordinate(target))
            } else {
                source.tap()
            }
            Thread.sleep(forTimeInterval: 0.45)
        }
        XCTFail("Opening reached its time limit for \(classID), last state \(status.label)")
    }
}
