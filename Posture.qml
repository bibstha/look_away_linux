import QtQuick

// The posture nudge: an arrow sweeping up the screen, with a short caption.
// It draws nothing interactive; the window around it is click-through.
Item {
    id: root
    property bool running: false

    // The trail and arrow rise together from the lower third to near the top.
    Item {
        id: sweep
        width: 220
        height: root.height * 0.5
        anchors.horizontalCenter: parent.horizontalCenter
        y: root.height * 0.55
        opacity: 0

        // A dark outline around a bright fill keeps it visible on light and dark themes.
        Rectangle {
            anchors.horizontalCenter: parent.horizontalCenter
            y: 70
            width: 30; height: parent.height - 70; radius: 15
            gradient: Gradient {
                GradientStop { position: 0; color: "#e0211d32" }
                GradientStop { position: 1; color: "#00211d32" }
            }
            Rectangle {
                anchors.horizontalCenter: parent.horizontalCenter
                y: 6
                width: 16; height: parent.height - 6; radius: 8
                gradient: Gradient {
                    GradientStop { position: 0; color: "#ffe08ab8" }
                    GradientStop { position: 1; color: "#00e08ab8" }
                }
            }
        }
        Canvas {
            anchors.horizontalCenter: parent.horizontalCenter
            width: 220; height: 130
            onPaint: {
                let c = getContext("2d")
                c.reset()
                c.lineCap = "round"
                c.lineJoin = "round"
                c.beginPath()
                c.moveTo(25, 110); c.lineTo(110, 25); c.lineTo(195, 110)
                c.strokeStyle = "#e6211d32"; c.lineWidth = 34; c.stroke()
                c.strokeStyle = "#e08ab8"; c.lineWidth = 20; c.stroke()
            }
        }

        SequentialAnimation {
            running: root.running
            loops: Animation.Infinite
            onStopped: { sweep.opacity = 0; sweep.y = root.height * 0.55 }
            ParallelAnimation {
                NumberAnimation { target: sweep; property: "y"; from: root.height * 0.55; to: root.height * 0.08; duration: 1100; easing.type: Easing.OutCubic }
                SequentialAnimation {
                    NumberAnimation { target: sweep; property: "opacity"; from: 0; to: 1; duration: 250; easing.type: Easing.OutCubic }
                    PauseAnimation { duration: 450 }
                    NumberAnimation { target: sweep; property: "opacity"; to: 0; duration: 400 }
                }
            }
            PauseAnimation { duration: 350 }
        }
    }

    Rectangle {
        anchors.horizontalCenter: parent.horizontalCenter
        y: root.height * 0.62
        width: caption.implicitWidth + 56; height: 76; radius: 24
        color: "#ee211d32"
        border.width: 1; border.color: "#35d9b3e8"
        Column {
            id: caption
            anchors.centerIn: parent
            spacing: 6
            Text {
                anchors.horizontalCenter: parent.horizontalCenter
                textFormat: Text.PlainText
                text: "Sit up straight"
                color: "#fff5fb"; font.family: "Inter"; font.pixelSize: 17; font.weight: Font.Medium
            }
            Text {
                anchors.horizontalCenter: parent.horizontalCenter
                textFormat: Text.PlainText
                text: "Lift your head and roll your shoulders back."
                color: "#bcb0ce"; font.family: "Inter"; font.pixelSize: 12; font.weight: Font.Medium
            }
        }
    }
}
