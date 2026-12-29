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
    }

    func testTactician() throws { try play("tactician") }
    func testArcanist() throws { try play("arcanist") }
    func testBloodStalker() throws { try play("bloodstalker") }
    func testAnnihilator() throws { try play("annihilator") }
    func testSentinel() throws { try play("sentinel") }
    func testSummoner() throws { try play("summoner") }
    func testBossFixture() throws { try play("tactician", goal: "fixture") }
    func testClaimAfterUpdate() throws {
        try play("tactician", goal: "claim")
        try play("tactician", goal: "restored")
        try play("tactician", goal: "restored")
    }

    private func play(_ classID: String, goal: String = "opening") throws {
        continueAfterFailure = false
        let url = try XCTUnwrap(Bundle(for: OpeningTests.self).url(forResource: "probe", withExtension: "js"))
        let script = try String(contentsOf: url, encoding: .utf8)
            .replacingOccurrences(of: "__CLASS__", with: classID)
            .replacingOccurrences(of: "__GOAL__", with: goal)
        app.launchEnvironment = ["MVM_SIMULATOR_PROBE": script]
        print("MVM_START_OPENING")
        app.launch()
        defer { app.terminate() }
        let status = app.staticTexts.matching(identifier: "mvm-state").firstMatch
        XCTAssertTrue(status.waitForExistence(timeout: 60), "Missing simulator observation channel")
        let origin = app.coordinate(withNormalizedOffset: .zero)
        let screen = app.frame.size
        var seen = Set<String>()
        let deadline = Date().addingTimeInterval(480)
        var previousStep: String?
        func coordinate(_ points: [Double]) -> XCUICoordinate {
            XCTAssertEqual(points.count, 2)
            XCTAssertTrue(points.allSatisfy { $0 > 0 && $0 < 1 })
            return origin.withOffset(CGVector(dx: points[0] * screen.width, dy: points[1] * screen.height))
        }
        while Date() < deadline {
            Thread.sleep(forTimeInterval: 0.25)
            let message = try JSONDecoder().decode(Message.self, from: Data(status.label.utf8))
            guard let step = message.step else { continue }
            if previousStep != step {
                print("MVM_CURRENT_STEP \(classID) \(goal) \(step)")
                previousStep = step
            }
            if step == "error" { XCTFail(message.reason ?? "Unknown game error"); return }
            if step == "reward" || step == "complete" {
                XCTAssertEqual(step, ["opening", "fixture"].contains(goal) ? "reward" : "complete")
                XCTAssertEqual(message.xp, goal == "opening" ? 100 : 200)
                if step == "reward" {
                    XCTAssertGreaterThan(message.choices ?? 0, 0)
                    XCTAssertTrue(Set(["learn", "wrong-target", "retry-lock", "defend", "tutorial-end-turn", "drone", "confirm"]).isSubset(of: seen))
                    if goal == "opening" {
                        XCTAssertTrue(seen.contains("attack") && seen.contains("map"))
                        // A cold relaunch must resume the actual offer.
                        app.terminate()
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
                                return
                            }
                            Thread.sleep(forTimeInterval: 0.3)
                        }
                        XCTFail("First reward did not reopen")
                    }
                } else if goal == "claim" {
                    XCTAssertTrue(seen.contains("claim"))
                }
                return
            }
            guard let points = message.from else { continue }
            seen.insert(step)
            let source = coordinate(points)
            if let target = message.to {
                source.press(forDuration: 0.08, thenDragTo: coordinate(target))
            } else {
                source.tap()
            }
            Thread.sleep(forTimeInterval: 0.45)
        }
        XCTFail("Opening did not finish for \(classID), last state \(status.label)")
    }
}
