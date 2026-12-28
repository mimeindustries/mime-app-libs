from _mirobot import send as _send


class Mirobot:
    def __init__(self):
        print("New Mirobot")

    def forward(self, distance):
        return self.__send('forward', distance)

    def back(self, distance):
        return self.__send('back', distance)

    def left(self, degrees):
        return self.__send('left', degrees)

    def right(self, degrees):
        return self.__send('right', degrees)

    # The angle is in degrees and the radius is in mm. A negative radius curves to the left
    def arc(self, angle, radius):
        return self.__send('arc', [float(angle), float(radius)])

    def penup(self):
        return self.__send('penup')

    def pendown(self):
        return self.__send('pendown')

    def beep(self, milliseconds=500):
        return self.__send('beep', milliseconds)

    def collideState(self):
        return self.__send('collideState')

    def followState(self):
        return self.__send('followState')

    # Waits until Mirobot has finished, and returns the reply if there is one
    def __send(self, cmd, arg=None):
        msg = {'cmd': cmd}
        if arg is not None:
            msg['arg'] = arg if isinstance(arg, list) else str(arg)
        return _send(msg)
