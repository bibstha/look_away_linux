import QtQuick
import "Model.js" as Model

// The stretch beside the break countdown: a rendered figure that demonstrates the move for a few
// seconds, then dims to a still so the eyes can go back to the distance. Model.js decides what shows.
Rectangle {
    id: root
    required property var stretch
    readonly property bool longBreak: stretch.kind === "long"
    // The step's start on this screen's clock, so the figure animates smoothly between service ticks.
    property real anchorMs: 0
    property string anchorKey: ""
    property real seconds: 0
    readonly property var now: Model.stretchAt(stretch.key, stretch.kind, seconds)

    function sync() {
        const key = stretch.kind + stretch.key + stretch.step
        if (key === anchorKey) return
        anchorKey = key
        anchorMs = Date.now() - stretch.step_elapsed_ms
        seconds = stretch.step_elapsed_ms / 1000
    }
    onStretchChanged: sync()
    Component.onCompleted: sync()

    Timer {
        // Smooth while demonstrating; a slow tick after that only moves the counters.
        interval: root.now.demo ? 40 : 250
        running: root.visible
        repeat: true
        onTriggered: root.seconds = (Date.now() - root.anchorMs) / 1000
    }

    implicitWidth: 640
    implicitHeight: row.implicitHeight + 48
    radius: 26
    color: "#b81b1828"
    border.width: 1; border.color: "#38a0b4ff"

    Row {
        id: row
        anchors.centerIn: parent
        spacing: 28

        Rectangle {
            id: scope
            width: 270; height: 300
            radius: 6
            color: "#1b1828"
            border.width: 1; border.color: "#28a0b4ff"
            Image {
                anchors.fill: parent
                anchors.margins: 6
                fillMode: Image.PreserveAspectFit
                asynchronous: false
                smooth: true
                source: Qt.resolvedUrl("stretches/" + root.stretch.key + "_" + String(root.now.frame).padStart(2, "0") + ".webp")
                opacity: root.now.demo ? 1 : 0.34
                Behavior on opacity { NumberAnimation { duration: 800; easing.type: Easing.OutCubic } }
                transform: Scale { origin.x: scope.width / 2 - 6; xScale: root.now.mirror ? -1 : 1 }
            }
            Text {
                x: 14; y: 12
                textFormat: Text.PlainText
                text: "● " + root.stretch.area.toUpperCase()
                color: "#ff8fb8"; font.family: "JetBrains Mono"; font.pixelSize: 11; font.letterSpacing: 0.5
                opacity: root.now.demo ? 1 : 0.6
            }
            Text {
                x: 14; anchors.bottom: parent.bottom; anchors.bottomMargin: 10
                textFormat: Text.PlainText
                text: root.now.reps > 1 ? "REP " + root.now.rep + " / " + root.now.reps : root.now.side.toUpperCase()
                color: "#c9c3dd"; font.family: "JetBrains Mono"; font.pixelSize: 11
                opacity: root.now.demo ? 1 : 0.6
            }
            Text {
                anchors.right: parent.right; anchors.rightMargin: 14; anchors.bottom: parent.bottom; anchors.bottomMargin: 10
                textFormat: Text.PlainText
                text: root.now.hold_left > 0 ? "HOLD " + root.now.hold_left + "s" : ""
                color: "#c9c3dd"; font.family: "JetBrains Mono"; font.pixelSize: 11
                opacity: root.now.demo ? 1 : 0.6
            }
        }

        Column {
            width: 300
            anchors.verticalCenter: parent.verticalCenter
            spacing: 10
            Text {
                textFormat: Text.PlainText
                text: root.longBreak ? "STAND UP AND STRETCH · " + (root.stretch.step + 1) + " OF " + root.stretch.steps.length : "WHILE YOU LOOK AWAY"
                color: "#fff1f8"; font.family: "Inter"; font.pixelSize: 12; font.letterSpacing: 2.4; font.weight: Font.Medium
            }
            Text {
                width: parent.width
                textFormat: Text.PlainText
                wrapMode: Text.WordWrap
                text: root.stretch.name
                color: "#fff9f3"; font.family: "Inter Display"; font.pixelSize: 26; font.weight: Font.DemiBold
            }
            Text {
                width: parent.width
                textFormat: Text.PlainText
                wrapMode: Text.WordWrap
                text: root.stretch.how
                color: "#fff1f8"; font.family: "Inter"; font.pixelSize: 15; lineHeight: 1.35; font.weight: Font.Medium
            }
            Rectangle {
                width: dose.implicitWidth + 22; height: 26; radius: 13
                color: "#1fffffff"
                Text {
                    id: dose
                    anchors.centerIn: parent
                    textFormat: Text.PlainText
                    text: root.stretch.dose
                    color: "#fff1f8"; font.family: "JetBrains Mono"; font.pixelSize: 12
                }
            }
            Text {
                visible: root.longBreak
                width: parent.width
                topPadding: 4
                textFormat: Text.PlainText
                wrapMode: Text.WordWrap
                text: root.now.say
                color: root.now.demo ? "#ffc6dc" : "#fff1f8"
                font.family: "Inter"; font.pixelSize: 18; font.weight: Font.DemiBold
            }
            Column {
                visible: root.longBreak
                width: parent.width
                spacing: 4
                topPadding: 4
                Repeater {
                    model: root.longBreak ? root.stretch.steps : []
                    delegate: Rectangle {
                        required property var modelData
                        required property int index
                        readonly property bool current: index === root.stretch.step
                        width: parent.width; height: 32; radius: 10
                        color: current ? "#20ffffff" : "transparent"
                        opacity: index < root.stretch.step ? 0.55 : 1
                        Rectangle {
                            x: 8; anchors.verticalCenter: parent.verticalCenter
                            width: 20; height: 20; radius: 10
                            color: parent.current ? "#ff8fb8" : "transparent"
                            border.width: parent.current ? 0 : 1; border.color: "#4dffffff"
                            Text {
                                anchors.centerIn: parent
                                textFormat: Text.PlainText
                                text: index < root.stretch.step ? "✓" : String(index + 1)
                                color: parent.parent.current ? "#211d32" : "#fff1f8"; font.family: "Inter"; font.pixelSize: 11
                            }
                        }
                        Text {
                            x: 38; anchors.verticalCenter: parent.verticalCenter
                            textFormat: Text.PlainText
                            text: modelData.name
                            color: parent.current ? "#fff9f3" : "#d9cde3"; font.family: "Inter"; font.pixelSize: 13; font.weight: Font.Medium
                        }
                        Text {
                            anchors.right: parent.right; anchors.rightMargin: 8; anchors.verticalCenter: parent.verticalCenter
                            textFormat: Text.PlainText
                            text: modelData.dose
                            color: "#cbbfd6"; font.family: "JetBrains Mono"; font.pixelSize: 11
                        }
                    }
                }
            }
            Text {
                topPadding: 4
                width: parent.width
                textFormat: Text.PlainText
                wrapMode: Text.WordWrap
                text: "Move gently. Stop if anything hurts or you feel dizzy."
                color: "#d9cde3"; font.family: "Inter"; font.pixelSize: 12; font.weight: Font.Medium
            }
        }
    }
}
